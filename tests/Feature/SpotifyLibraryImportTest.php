<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\YoutubeMatch;
use App\Support\SpotifyApi;
use Closure;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SpotifyLibraryImportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.spotify.client_id' => 'client-id',
            'services.spotify.client_secret' => 'client-secret',
        ]);
        // A request no fake answers fails the test instead of reaching Spotify
        Http::preventStrayRequests();
    }

    private function connectedUser(bool $expired = false): User
    {
        $user = User::forceCreate([
            'name' => 'Importer',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
        ]);
        $user->spotifyToken()->create([
            'access_token' => 'user-token',
            'refresh_token' => 'refresh-token',
            'expires_at' => $expired ? now()->subMinute() : now()->addHour(),
        ]);

        return $user;
    }

    /** A liked/playlist item wrapping a plain track with three cover sizes. */
    private function track(string $id, string $title, string $artist = 'Artist'): array
    {
        return [
            'is_local' => false,
            'track' => [
                'id' => $id,
                'type' => 'track',
                'name' => $title,
                'artists' => [['name' => $artist]],
                'album' => [
                    'name' => 'Album',
                    'images' => [
                        ['url' => "https://i.scdn.co/{$id}/640", 'width' => 640],
                        ['url' => "https://i.scdn.co/{$id}/300", 'width' => 300],
                        ['url' => "https://i.scdn.co/{$id}/64", 'width' => 64],
                    ],
                ],
            ],
        ];
    }

    /** The same track as a playlist entry since Spotify's February 2026 changes: under "item". */
    private function item(string $id, string $title, string $artist = 'Artist'): array
    {
        return ['is_local' => false, 'item' => $this->track($id, $title, $artist)['track']];
    }

    /**
     * Fake a paged Spotify endpoint over a full item list, honouring the
     * offset/limit query like the real API. Takes the list by reference so a
     * test can change "what Spotify has" between calls.
     */
    private function paged(array &$items): Closure
    {
        return function (Request $request) use (&$items) {
            parse_str((string) parse_url($request->url(), PHP_URL_QUERY), $query);
            $offset = (int) ($query['offset'] ?? 0);
            $limit = (int) ($query['limit'] ?? 50);
            $next = $offset + $limit < count($items)
                ? 'https://api.spotify.com/v1/next?offset='.($offset + $limit)
                : null;

            return Http::response([
                'items' => array_slice($items, $offset, $limit),
                'total' => count($items),
                'next' => $next,
            ]);
        };
    }

    private function fakeLibrary(array $liked, array $playlists, array $tracksByPlaylist): void
    {
        $stubs = [
            'api.spotify.com/v1/me/tracks*' => $this->paged($liked),
            'api.spotify.com/v1/me/playlists*' => $this->paged($playlists),
        ];
        foreach ($tracksByPlaylist as $id => $tracks) {
            $stubs["api.spotify.com/v1/playlists/{$id}/items*"] = $this->paged($tracks);
            $name = collect($playlists)->firstWhere('id', $id)['name'] ?? 'Untitled';
            $stubs["api.spotify.com/v1/playlists/{$id}?*"] = Http::response(['name' => $name]);
        }
        $stubs['accounts.spotify.com/*'] = Http::response(['access_token' => 'fresh-token', 'expires_in' => 3600]);

        Http::fake($stubs);
    }

    public function test_requires_a_connected_spotify_account(): void
    {
        Http::fake();
        $user = User::forceCreate([
            'name' => 'Nobody',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
        ]);

        // No token at all: connecting is what helps, not trying again
        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'plan'])
            ->assertOk()
            ->assertExactJson(['success' => false, 'error' => 'Connect Spotify first, or paste a public profile link']);

        Http::assertNothingSent();
    }

    public function test_plan_lists_liked_songs_then_every_playlist_in_spotify_order(): void
    {
        $this->fakeLibrary(
            liked: [$this->track('t1', 'One'), $this->track('t2', 'Two')],
            playlists: [
                ['id' => 'pl1', 'name' => 'Road Trip', 'items' => ['total' => 3]],
                // As playlists came before Spotify's February 2026 changes
                ['id' => 'pl2', 'name' => 'Focus', 'tracks' => ['total' => 12]],
            ],
            tracksByPlaylist: [],
        );

        $sources = $this->actingAs($this->connectedUser())
            ->postJson('/spotify-library', ['action' => 'plan'])
            ->assertOk()
            ->assertJson(['success' => true])
            ->json('sources');

        $this->assertSame([
            ['kind' => 'liked', 'id' => '', 'name' => 'Liked Songs', 'total' => 2],
            ['kind' => 'playlist', 'id' => 'pl1', 'name' => 'Road Trip', 'total' => 3],
            ['kind' => 'playlist', 'id' => 'pl2', 'name' => 'Focus', 'total' => 12],
        ], $sources);
    }

    public function test_importing_says_to_try_again_when_spotify_only_failed_to_refresh_the_token(): void
    {
        // An expired token, and Spotify's token service failing, busy or slow
        // just then: trying again may help, connecting again wouldn't. Only
        // Spotify refusing the refresh says to connect.
        $answer = null;
        Http::fake(['accounts.spotify.com/*' => function () use (&$answer) {
            return $answer();
        }]);
        $passing = [
            '503' => fn () => Http::response('upstream connect error', 503),
            '429' => fn () => Http::response('', 429),
            'timeout' => fn () => throw new ConnectionException('cURL error 28: Operation timed out'),
        ];
        foreach ($passing as $label => $fail) {
            $answer = $fail;
            $user = $this->connectedUser(expired: true);
            $this->actingAs($user)->postJson('/spotify-library', ['action' => 'plan'])->assertOk()
                ->assertExactJson(['success' => false, 'error' => 'Spotify couldn’t read your library just now. Try again in a moment.']);
            $this->actingAs($user)->postJson('/spotify-library', ['action' => 'import', 'kind' => 'liked', 'offset' => 0])->assertOk()
                ->assertExactJson(['success' => false, 'error' => 'Spotify couldn’t read your Liked Songs just now. Try again in a moment.']);
        }

        // Spotify refusing the refresh ends the connection: said once, then
        // the account reads as one never connected
        $answer = fn () => Http::response(['error' => 'invalid_grant', 'error_description' => 'Refresh token revoked'], 400);
        $ended = SpotifyApi::ENDED.' Connect Spotify again in Settings → Account.';
        $user = $this->connectedUser(expired: true);
        $this->actingAs($user)->postJson('/spotify-library', ['action' => 'plan'])->assertOk()
            ->assertExactJson(['success' => false, 'error' => $ended, 'ended' => true]);
        $this->actingAs($user)->postJson('/spotify-library', ['action' => 'import', 'kind' => 'liked', 'offset' => 0])->assertOk()
            ->assertExactJson(['success' => false, 'error' => 'Connect Spotify first']);
        $user = $this->connectedUser(expired: true);
        $this->actingAs($user)->postJson('/spotify-library', ['action' => 'import', 'kind' => 'liked', 'offset' => 0])->assertOk()
            ->assertExactJson(['success' => false, 'error' => $ended, 'ended' => true]);
        $this->actingAs($user)->postJson('/spotify-library', ['action' => 'plan'])->assertOk()
            ->assertExactJson(['success' => false, 'error' => 'Connect Spotify first, or paste a public profile link']);
    }

    public function test_plan_omits_liked_songs_when_there_are_none(): void
    {
        $this->fakeLibrary([], [['id' => 'pl1', 'name' => 'Road Trip', 'tracks' => ['total' => 3]]], []);

        $sources = $this->actingAs($this->connectedUser())
            ->postJson('/spotify-library', ['action' => 'plan'])
            ->json('sources');

        $this->assertSame(['playlist'], array_column($sources, 'kind'));
    }

    public function test_imports_liked_songs_in_chunks_preserving_order(): void
    {
        $liked = [];
        for ($i = 1; $i <= 120; $i++) {
            $liked[] = $this->track("t{$i}", "Song {$i}");
        }
        $this->fakeLibrary($liked, [], []);
        $user = $this->connectedUser();

        // Two 50-track pages per call: 100 songs, then the remaining 20.
        $first = $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'liked', 'offset' => 0])
            ->assertOk()
            ->json();
        $this->assertSame(
            ['success' => true, 'done' => false, 'next_offset' => 100, 'imported' => 100, 'slug' => 'spotify-liked'],
            $first,
        );

        $second = $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'liked', 'offset' => 100])
            ->assertOk()
            ->json();
        $this->assertTrue($second['done']);
        $this->assertSame(20, $second['imported']);

        $playlist = $user->playlists()->where('slug', 'spotify-liked')->firstOrFail();
        $this->assertSame('Liked Songs', $playlist->name);
        $this->assertSame('spotify', $playlist->source);

        $songs = $playlist->songs()->orderBy('position')->get();
        $this->assertCount(120, $songs);
        $this->assertSame(range(0, 119), $songs->pluck('position')->all());
        $this->assertSame('Song 1', $songs->first()->title);
        $this->assertSame('Song 120', $songs->last()->title);
        $this->assertSame('t1', $songs->first()->spotify_id);
        // First cover of at least 300px (Spotify lists largest first), exactly
        // like the single-playlist import.
        $this->assertSame('https://i.scdn.co/t1/640', $songs->first()->cover);
    }

    public function test_imports_a_playlist_under_its_spotify_name_skipping_local_tracks_and_episodes(): void
    {
        $tracks = [
            $this->item('t1', 'Keep Me'),
            ['is_local' => true, 'item' => ['id' => null, 'type' => 'track', 'name' => 'Local File', 'artists' => [], 'album' => [], 'is_local' => true]],
            ['is_local' => false, 'item' => ['id' => 'ep1', 'type' => 'episode', 'name' => 'Podcast', 'artists' => [], 'album' => []]],
            $this->item('t2', 'Also Me', 'Band'),
        ];
        $this->fakeLibrary([], [['id' => 'pl1', 'name' => 'Road Trip', 'tracks' => ['total' => 4]]], ['pl1' => $tracks]);
        // Someone already played t2 here, so its YouTube match is cached.
        YoutubeMatch::create(['spotify_id' => YoutubeMatch::cacheKey('t2', 'Also Me', 'Band'), 'youtube_id' => 'yyyyyyyyyyy']);
        $user = $this->connectedUser();

        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'done' => true, 'imported' => 2, 'slug' => 'spotify-pl1']);

        $playlist = $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail();
        $this->assertSame('Road Trip', $playlist->name);
        $this->assertSame('spotify', $playlist->source);

        $songs = $playlist->songs()->orderBy('position')->get();
        $this->assertSame(['Keep Me', 'Also Me'], $songs->pluck('title')->all());
        $this->assertSame('Band', $songs[1]->artist);
        // A linked account's import reuses the match too: a re-sync must give
        // its songs back the keys they had (hearts and plays go by them), and
        // a Premium page streams them from Spotify all the same.
        $this->assertSame('yyyyyyyyyyy', $songs[1]->youtube_id);
        $this->assertNull($songs[0]->youtube_id);
    }

    public function test_an_import_stops_at_the_library_ceilings_and_says_so(): void
    {
        $tracks = [$this->track('t1', 'One'), $this->track('t2', 'Two'), $this->track('t3', 'Three')];
        $this->fakeLibrary([], [
            ['id' => 'pl1', 'name' => 'Road Trip', 'tracks' => ['total' => 3]],
            ['id' => 'pl2', 'name' => 'Second', 'tracks' => ['total' => 3]],
        ], ['pl1' => $tracks, 'pl2' => $tracks]);
        $user = $this->connectedUser();
        config(['library.playlist_songs' => 2, 'library.playlists' => 1]);

        // Two of the three fit, and the answer says why the third did not
        $res = $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()->json();
        $this->assertFalse($res['success']);
        $this->assertStringContainsString('No room', $res['error']);
        $this->assertSame(2, $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()->songs()->count());

        // No second mirror once the account holds as many playlists as it may
        $res = $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl2', 'offset' => 0])
            ->assertOk()->json();
        $this->assertFalse($res['success']);
        $this->assertStringContainsString('playlists', $res['error']);
        $this->assertNull($user->playlists()->where('slug', 'spotify-pl2')->first());
    }

    public function test_reimporting_syncs_a_mirrored_playlist_instead_of_duplicating_it(): void
    {
        $tracks = [$this->track('t1', 'One'), $this->track('t2', 'Two'), $this->track('t3', 'Three')];
        Http::fake([
            'api.spotify.com/v1/playlists/pl1/items*' => $this->paged($tracks),
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
        ]);
        $user = $this->connectedUser();
        $import = fn () => $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true]);

        $import();
        $playlist = $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail();
        $playlist->update(['color' => '#123456']);

        // Spotify changed since: one track dropped, one added.
        $tracks = [$this->track('t1', 'One'), $this->track('t3', 'Three'), $this->track('t4', 'Four')];
        $import();

        $this->assertSame(1, $user->playlists()->where('slug', 'spotify-pl1')->count());
        $songs = $playlist->songs()->orderBy('position')->get();
        $this->assertSame(['One', 'Three', 'Four'], $songs->pluck('title')->all());
        $this->assertSame([0, 1, 2], $songs->pluck('position')->all());
        // The colour picked here survives a sync; only the songs mirror Spotify.
        $this->assertSame('#123456', $playlist->fresh()->color);
    }

    public function test_a_resync_gives_each_track_back_the_video_it_had(): void
    {
        $tracks = [$this->track('t1', 'One'), $this->track('t2', 'Two'), $this->track('t2', 'Two'), $this->track('t3', 'Three')];
        Http::fake([
            'api.spotify.com/v1/playlists/pl1/tracks*' => $this->paged($tracks),
            'api.spotify.com/v1/playlists/pl1/items*' => $this->paged($tracks),
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
        ]);
        // t1's match was cached when the playlist was first imported
        YoutubeMatch::create(['spotify_id' => YoutubeMatch::cacheKey('t1', 'One', 'Artist'), 'youtube_id' => 'firstMatch1']);
        $user = $this->connectedUser();
        $import = fn () => $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'done' => true]);

        $import();
        $playlist = $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail();
        $this->assertSame(['firstMatch1', null, null, null], $playlist->songs()->orderBy('position')->pluck('youtube_id')->all());

        // Since then: t2's second copy had a match stored on it (a page of an
        // account without Spotify linked); matches for t2 and t3 were cached
        // for everyone (a linked account's pages used them for the page only),
        // and t1's changed. Spotify added t4, whose match is cached too.
        $playlist->songs()->where('position', 2)->update(['youtube_id' => 'storedOn2bb']);
        YoutubeMatch::create(['spotify_id' => YoutubeMatch::cacheKey('t2', 'Two', 'Artist'), 'youtube_id' => 'cachedLater']);
        YoutubeMatch::create(['spotify_id' => YoutubeMatch::cacheKey('t3', 'Three', 'Artist'), 'youtube_id' => 'cachedLate3']);
        YoutubeMatch::query()->where('spotify_id', YoutubeMatch::cacheKey('t1', 'One', 'Artist'))->update(['youtube_id' => 'otherMatch1']);
        YoutubeMatch::create(['spotify_id' => YoutubeMatch::cacheKey('t4', 'Four', 'Artist'), 'youtube_id' => 'cachedMatc4']);
        $tracks[] = $this->track('t4', 'Four');

        $import();

        // Every track the mirror had keeps its video (or its lack of one), so
        // its key and the hearts and plays that go by it stay; only t4, new
        // to it, takes the cached match
        $this->assertSame(['firstMatch1', null, 'storedOn2bb', null, 'cachedMatc4'], $playlist->songs()->orderBy('position')->pluck('youtube_id')->all());
        $this->assertFalse(Cache::has('spotify-sync-videos:'.$user->id.':spotify-pl1'));
    }

    public function test_a_resync_keeps_the_key_of_a_track_a_linked_account_played_from_youtube(): void
    {
        $id = '4uLU6hMCjMI75M1A2tKUQC';
        $tracks = [$this->track($id, 'Title')];
        $search = ['v' => ['videoRenderer' => ['videoId' => 'newMatch123']]];
        Http::fake([
            'api.spotify.com/v1/playlists/pl1/tracks*' => $this->paged($tracks),
            'api.spotify.com/v1/playlists/pl1/items*' => $this->paged($tracks),
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
            'www.youtube.com/*' => Http::response('<script>var ytInitialData = '.json_encode($search).';</script>'),
        ]);
        $user = $this->connectedUser();
        $user->forceFill(['spotify_user_id' => 'spotify-listener'])->save();
        $import = fn () => $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'done' => true]);
        $key = fn () => $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()->songs()->firstOrFail()->frontendKey();

        $import();
        $this->assertSame('sp:'.$id, $key());

        // Its page played it from YouTube, with a match used for that page only
        // (and cached for everyone)
        $this->actingAs($user)->postJson('/spotify-resolve', [
            'spotify_id' => $id, 'title' => 'Title', 'artist' => 'Artist', 'playlist_key' => '', 'song_index' => -1,
        ])->assertOk()->assertJson(['success' => true, 'youtube_id' => 'newMatch123', 'saved' => false]);
        $this->assertSame('sp:'.$id, $key());

        $import();

        $this->assertSame('sp:'.$id, $key());
    }

    public function test_a_resync_over_several_chunks_keeps_every_tracks_video(): void
    {
        // More than one chunk: 2 pages of 100 each
        $tracks = [];
        for ($i = 0; $i < 230; $i++) {
            $tracks[] = $this->track('t'.$i, 'Song '.$i);
        }
        Http::fake([
            'api.spotify.com/v1/playlists/pl1/tracks*' => $this->paged($tracks),
            'api.spotify.com/v1/playlists/pl1/items*' => $this->paged($tracks),
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Long One']),
        ]);
        $user = $this->connectedUser();
        $sync = function () use ($user): void {
            $first = $this->actingAs($user)
                ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
                ->assertOk()->assertJson(['success' => true, 'done' => false])->json();
            $this->actingAs($user)
                ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => $first['next_offset']])
                ->assertOk()->assertJson(['success' => true, 'done' => true]);
        };

        $sync();
        $playlist = $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail();
        // A match stored on a song in each chunk; matches cached since for all of them
        $playlist->songs()->whereIn('position', [5, 210])->get()->each(fn ($song) => $song->update(['youtube_id' => 'stored'.str_pad((string) $song->position, 5, '0', STR_PAD_LEFT)]));
        foreach ($tracks as $i => $track) {
            YoutubeMatch::create(['spotify_id' => YoutubeMatch::cacheKey('t'.$i, 'Song '.$i, 'Artist'), 'youtube_id' => 'cached'.str_pad((string) $i, 5, '0', STR_PAD_LEFT)]);
        }
        $before = $playlist->songs()->orderBy('position')->get()->map->frontendKey()->all();

        $sync();

        $this->assertSame($before, $playlist->songs()->orderBy('position')->get()->map->frontendKey()->all());
        $this->assertSame('yt:stored00005', $before[5]);
        $this->assertSame('yt:stored00210', $before[210]);
        $this->assertSame('sp:t220', $before[220]);
    }

    /**
     * A playlist's songs as Spotify serves them (either endpoint: /tracks,
     * or /items once the import reads that), failing from a given offset on
     * while $failFrom says so.
     */
    private function fakeFlakyPlaylist(array &$tracks, ?int &$failFrom, string $name = 'Long One'): void
    {
        $paged = $this->paged($tracks);
        $songs = function (Request $request) use ($paged, &$failFrom) {
            parse_str((string) parse_url($request->url(), PHP_URL_QUERY), $query);
            if ($failFrom !== null && (int) ($query['offset'] ?? 0) >= $failFrom) {
                return Http::response('Spotify is having a moment', 503);
            }

            return $paged($request);
        };
        Http::fake([
            'api.spotify.com/v1/playlists/pl1/tracks*' => $songs,
            'api.spotify.com/v1/playlists/pl1/items*' => $songs,
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => $name]),
            // (A sync weeks later refreshes the token first)
            'accounts.spotify.com/*' => Http::response(['access_token' => 'fresh-token', 'expires_in' => 3600]),
        ]);
    }

    /** Syncs playlist pl1 chunk by chunk, as the browser does; false once a chunk fails. */
    private function syncPlaylist(User $user): bool
    {
        $offset = 0;
        do {
            $res = $this->actingAs($user)
                ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => $offset])
                ->assertOk()->json();
            if (empty($res['success'])) {
                return false;
            }
            $offset = $res['next_offset'];
        } while (empty($res['done']));

        return true;
    }

    private function playlistKeys(User $user): array
    {
        return $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()
            ->songs()->orderBy('position')->get()->map->frontendKey()->all();
    }

    public function test_a_sync_cut_short_and_run_again_keeps_a_repeated_tracks_later_video(): void
    {
        // The same track at 5 (no video) and at 210 (a video stored on it):
        // one copy on each side of where the sync below stops
        $tracks = [];
        for ($i = 0; $i < 230; $i++) {
            $tracks[] = in_array($i, [5, 210], true) ? $this->track('dup', 'Twice') : $this->track('t'.$i, 'Song '.$i);
        }
        $failFrom = null;
        $this->fakeFlakyPlaylist($tracks, $failFrom);
        $user = $this->connectedUser();
        $this->assertTrue($this->syncPlaylist($user));
        $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()->songs()->where('position', 210)->update(['youtube_id' => 'storedOn210']);
        $before = $this->playlistKeys($user);
        $this->assertSame(['sp:dup', 'yt:storedOn210'], [$before[5], $before[210]]);

        // A re-sync whose second chunk Spotify fails: the copy stops at 200
        $failFrom = 200;
        $this->assertFalse($this->syncPlaylist($user));
        $this->assertCount(200, $this->playlistKeys($user));

        // Run again: every track has its key back, the later copy included
        $failFrom = null;
        $this->assertTrue($this->syncPlaylist($user));
        $this->assertSame($before, $this->playlistKeys($user));
    }

    public function test_a_sync_cut_short_and_run_again_weeks_later_keeps_keys_past_where_it_stopped(): void
    {
        $tracks = [];
        for ($i = 0; $i < 230; $i++) {
            $tracks[] = $this->track('t'.$i, 'Song '.$i);
        }
        $failFrom = null;
        $this->fakeFlakyPlaylist($tracks, $failFrom);
        $user = $this->connectedUser();
        $this->assertTrue($this->syncPlaylist($user));
        // Matches cached since for every track (a linked account's pages used
        // them for the page only)
        foreach ($tracks as $i => $track) {
            YoutubeMatch::create(['spotify_id' => YoutubeMatch::cacheKey('t'.$i, 'Song '.$i, 'Artist'), 'youtube_id' => 'cached'.str_pad((string) $i, 5, '0', STR_PAD_LEFT)]);
        }
        $before = $this->playlistKeys($user);

        $failFrom = 200;
        $this->assertFalse($this->syncPlaylist($user));
        $this->travel(3)->weeks();
        $failFrom = null;
        $this->assertTrue($this->syncPlaylist($user));

        $this->assertSame($before, $this->playlistKeys($user));
        $this->assertSame('sp:t220', $before[220]);
    }

    public function test_a_track_spotify_now_has_more_copies_of_gives_each_the_video_it_had(): void
    {
        $tracks = [$this->track('t1', 'One')];
        $failFrom = null;
        $this->fakeFlakyPlaylist($tracks, $failFrom, 'Road Trip');
        $user = $this->connectedUser();
        $this->assertTrue($this->syncPlaylist($user));
        $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()->songs()->update(['youtube_id' => 'storedOnOne']);

        // Added twice more on Spotify
        $tracks[] = $this->track('t1', 'One');
        $tracks[] = $this->track('t1', 'One');
        $this->assertTrue($this->syncPlaylist($user));

        $this->assertSame(['yt:storedOnOne', 'yt:storedOnOne', 'yt:storedOnOne'], $this->playlistKeys($user));
    }

    public function test_refreshes_an_expired_token_before_reading_the_library(): void
    {
        $this->fakeLibrary([$this->track('t1', 'One')], [], []);
        $user = $this->connectedUser(expired: true);

        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'plan'])
            ->assertOk()
            ->assertJson(['success' => true]);

        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'accounts.spotify.com')
            && $request['grant_type'] === 'refresh_token');
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/me/tracks')
            && $request->hasHeader('Authorization', 'Bearer fresh-token'));
        $this->assertSame('fresh-token', $user->spotifyToken()->firstOrFail()->access_token);
    }

    public function test_reports_spotifys_retry_after_when_rate_limited(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
            'api.spotify.com/v1/playlists/pl1/items*' => Http::response(['error' => 'slow down'], 429, ['Retry-After' => '7']),
        ]);
        $user = $this->connectedUser();

        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => false, 'retry_after' => 7]);

        // Nothing is written until a chunk's pages are all in hand.
        $this->assertFalse($user->playlists()->where('slug', 'spotify-pl1')->exists());
    }

    private function plainUser(): User
    {
        return User::forceCreate([
            'name' => 'Visitor',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
        ]);
    }

    public function test_plans_a_public_profile_with_the_app_credentials_and_skips_spotify_made_playlists(): void
    {
        $playlists = [
            ['id' => 'pl1', 'name' => 'Road Trip', 'owner' => ['id' => 'matei'], 'items' => ['total' => 3]],
            ['id' => 'dw', 'name' => 'Discover Weekly', 'owner' => ['id' => 'spotify'], 'tracks' => ['total' => 30]],
        ];
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'app-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/users/matei/playlists*' => $this->paged($playlists),
        ]);

        $plan = $this->actingAs($this->plainUser())
            ->postJson('/spotify-library', ['action' => 'plan', 'profile' => 'https://open.spotify.com/user/matei?si=abc'])
            ->assertOk()
            ->assertJson(['success' => true, 'skipped' => 1])
            ->json();

        $this->assertSame([['kind' => 'playlist', 'id' => 'pl1', 'name' => 'Road Trip', 'total' => 3]], $plan['sources']);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'accounts.spotify.com')
            && $request['grant_type'] === 'client_credentials');
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/users/matei/playlists')
            && $request->hasHeader('Authorization', 'Bearer app-token'));
    }

    public function test_imports_a_public_playlist_without_a_connected_account(): void
    {
        $tracks = [$this->item('t1', 'One'), $this->item('t2', 'Two')];
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'app-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/playlists/pl1/items*' => $this->paged($tracks),
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
        ]);
        $user = $this->plainUser();

        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'done' => true, 'imported' => 2, 'slug' => 'spotify-pl1']);

        $playlist = $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail();
        $this->assertSame(['One', 'Two'], $playlist->songs()->orderBy('position')->pluck('title')->all());
    }

    public function test_liked_songs_still_need_a_connected_account(): void
    {
        Http::fake();

        $this->actingAs($this->plainUser())
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'liked', 'offset' => 0])
            ->assertOk()
            ->assertExactJson(['success' => false, 'error' => 'Connect Spotify first']);

        Http::assertNothingSent();
    }

    public function test_explains_missing_server_credentials(): void
    {
        Http::fake();
        config(['services.spotify.client_id' => null, 'services.spotify.client_secret' => null]);

        $error = $this->actingAs($this->plainUser())
            ->postJson('/spotify-library', ['action' => 'plan', 'profile' => 'https://open.spotify.com/user/matei'])
            ->assertOk()
            ->assertJson(['success' => false])
            ->json('error');

        $this->assertStringContainsString('SPOTIFY_CLIENT_ID', $error);
        Http::assertNothingSent();
    }

    public function test_explains_rejected_server_credentials(): void
    {
        Http::fake(['accounts.spotify.com/*' => Http::response(['error' => 'invalid_client'], 400)]);

        $error = $this->actingAs($this->plainUser())
            ->postJson('/spotify-library', ['action' => 'plan', 'profile' => 'https://open.spotify.com/user/matei'])
            ->assertOk()
            ->assertJson(['success' => false])
            ->json('error');

        $this->assertStringContainsString('rejected', $error);
    }

    public function test_reading_with_the_apps_credentials_says_to_try_again_when_spotify_only_failed_to_give_a_token(): void
    {
        // Spotify's token service failing, busy or slow just then, or a proxy
        // answering for it: the server's keys weren't turned down, and asking
        // again may well work
        $answer = null;
        Http::fake(['accounts.spotify.com/*' => function () use (&$answer) {
            return $answer();
        }]);
        $passing = [
            '503' => fn () => Http::response('upstream connect error', 503),
            '429' => fn () => Http::response('', 429),
            'timeout' => fn () => throw new ConnectionException('cURL error 28: Operation timed out'),
            'no access_token' => fn () => Http::response(['token_type' => 'Bearer'], 200),
        ];
        foreach ($passing as $fail) {
            $answer = $fail;
            // Without Spotify connected, and with a token Spotify couldn't refresh either
            foreach ([$this->plainUser(), $this->connectedUser(expired: true)] as $user) {
                $this->actingAs($user)->postJson('/spotify-library', ['action' => 'plan', 'profile' => 'https://open.spotify.com/user/matei'])->assertOk()
                    ->assertExactJson(['success' => false, 'error' => 'Spotify couldn’t read that profile just now. Try again in a moment.']);
                $this->actingAs($user)->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])->assertOk()
                    ->assertExactJson(['success' => false, 'error' => 'Spotify couldn’t read that playlist just now. Try again in a moment.']);
            }
        }
    }

    public function test_every_read_names_the_servers_keys_when_spotify_refuses_them_or_they_are_missing(): void
    {
        // A secret rotated in Spotify's dashboard, or one left unset: neither
        // trying nor connecting again helps, so the library's own reads say
        // what to fix as the profile's and the playlist's do
        $reads = [
            ['action' => 'plan'],
            ['action' => 'import', 'kind' => 'liked', 'offset' => 0],
            ['action' => 'plan', 'profile' => 'https://open.spotify.com/user/matei'],
            ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0],
        ];
        $asked = 0;
        $answer = null;
        Http::fake(['accounts.spotify.com/*' => function () use (&$answer, &$asked) {
            $asked++;

            return $answer();
        }]);
        $refused = [
            'invalid_client' => fn () => Http::response(['error' => 'invalid_client', 'error_description' => 'Invalid client'], 400),
            'invalid_client 401' => fn () => Http::response(['error' => 'invalid_client', 'error_description' => 'Invalid client secret'], 401, ['WWW-Authenticate' => 'Basic realm="spotify"']),
        ];
        foreach ($refused as $fail) {
            $answer = $fail;
            foreach ($reads as $read) {
                $this->actingAs($this->connectedUser(expired: true))->postJson('/spotify-library', $read)->assertOk()
                    ->assertExactJson(['success' => false, 'error' => 'Spotify rejected this server\'s credentials (see the log). Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.']);
            }
        }

        // The secret unset while the client id is set, so the page still
        // offers the import: Spotify isn't asked
        config(['services.spotify.client_secret' => null]);
        $asked = 0;
        foreach ($reads as $read) {
            $this->actingAs($this->connectedUser(expired: true))->postJson('/spotify-library', $read)->assertOk()
                ->assertExactJson(['success' => false, 'error' => 'Spotify is not set up on this server yet: add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET to its environment.']);
        }
        $this->assertSame(0, $asked);
    }

    public function test_rejects_a_link_that_is_not_a_profile(): void
    {
        Http::fake();
        $user = $this->connectedUser();

        foreach (['https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', 'not a profile!'] as $profile) {
            $this->actingAs($user)
                ->postJson('/spotify-library', ['action' => 'plan', 'profile' => $profile])
                ->assertOk()
                ->assertJson(['success' => false]);
        }

        Http::assertNothingSent();
    }

    public function test_rejects_malformed_import_requests_before_calling_spotify(): void
    {
        Http::fake();
        $user = $this->connectedUser();

        foreach ([
            ['action' => 'import', 'kind' => 'albums', 'offset' => 0],
            ['action' => 'import', 'kind' => 'playlist', 'id' => '../etc', 'offset' => 0],
            ['action' => 'import', 'kind' => 'playlist', 'offset' => 0],
            ['action' => 'import', 'kind' => 'liked', 'offset' => -5],
            ['action' => 'nope'],
        ] as $payload) {
            $this->actingAs($user)
                ->postJson('/spotify-library', $payload)
                ->assertOk()
                ->assertJson(['success' => false]);
        }

        Http::assertNothingSent();
    }

    public function test_a_playlist_is_read_from_its_items_100_at_a_time_without_a_fields_filter(): void
    {
        $this->fakeLibrary([], [['id' => 'pl1', 'name' => 'Road Trip', 'items' => ['total' => 1]]], ['pl1' => [$this->item('t1', 'One')]]);

        $this->actingAs($this->connectedUser())
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'imported' => 1]);

        // GET /playlists/{id}/tracks is gone for apps on Spotify's Personal
        // tier. Episodes are named as a type this app knows, so they come as
        // episodes (and stay behind), not mapped to tracks.
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/v1/playlists/pl1/items')
            && $request['limit'] === 100 && ! isset($request['fields']) && ($request['additional_types'] ?? null) === 'track,episode');
        Http::assertNotSent(fn (Request $request) => preg_match('#/v1/playlists/[^/?]+/tracks#', $request->url()) === 1);
    }

    public function test_entries_spotify_left_empty_are_skipped(): void
    {
        $entries = [$this->item('t1', 'One'), ['is_local' => false, 'item' => null], null, $this->item('t2', 'Two')];
        $this->fakeLibrary([], [['id' => 'pl1', 'name' => 'Road Trip', 'items' => ['total' => 4]]], ['pl1' => $entries]);
        $user = $this->connectedUser();

        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'done' => true, 'imported' => 2]);

        $titles = $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()->songs()->orderBy('position')->pluck('title')->all();
        $this->assertSame(['One', 'Two'], $titles);
    }

    public function test_a_later_page_of_entries_spotify_left_empty_ends_the_playlist(): void
    {
        $entries = [];
        for ($i = 0; $i < 100; $i++) {
            $entries[] = $this->item('t'.$i, 'Song '.$i);
        }
        // The last two songs are no longer on Spotify
        $entries[] = ['is_local' => false, 'item' => null];
        $entries[] = ['is_local' => false, 'item' => null];
        $this->fakeLibrary([], [['id' => 'pl1', 'name' => 'Road Trip', 'items' => ['total' => 102]]], ['pl1' => $entries]);

        $this->actingAs($this->connectedUser())
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'done' => true, 'imported' => 100, 'next_offset' => 102]);
    }

    public function test_a_first_page_of_songs_spotify_no_longer_has_is_read_not_refused(): void
    {
        // Spotify: "An item can also be null … Skip those items." A playlist
        // whose first 100 songs are all gone must still sync, not fail forever.
        $entries = array_fill(0, 100, ['is_local' => false, 'item' => null]);
        $entries[] = $this->item('t1', 'Still Here');
        $this->fakeLibrary([], [['id' => 'pl1', 'name' => 'Old Mix', 'items' => ['total' => 101]]], ['pl1' => $entries]);
        $user = $this->connectedUser();

        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'done' => true, 'imported' => 1]);

        $this->assertSame(['Still Here'], $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()->songs()->pluck('title')->all());
    }

    public function test_a_playlist_emptied_on_spotify_empties_its_mirror_on_the_next_sync(): void
    {
        $page = ['items' => [$this->item('t1', 'One'), $this->item('t2', 'Two')], 'total' => 2, 'next' => null];
        Http::fake([
            'api.spotify.com/v1/playlists/pl1/items*' => function () use (&$page) {
                return Http::response($page);
            },
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
        ]);
        $user = $this->connectedUser();
        $import = fn () => $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk();

        $import()->assertJson(['success' => true, 'imported' => 2]);
        $mirror = $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail();

        // Every song taken off on Spotify: no entries, and Spotify says none
        $page = ['items' => [], 'total' => 0, 'next' => null];
        $import()->assertJson(['success' => true, 'done' => true, 'imported' => 0]);
        $this->assertSame(0, $mirror->songs()->count());
    }

    public function test_an_empty_playlist_imports_as_an_empty_mirror(): void
    {
        $this->fakeLibrary([], [['id' => 'pl1', 'name' => 'Someday', 'items' => ['total' => 0]]], ['pl1' => []]);
        $user = $this->connectedUser();

        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk()
            ->assertJson(['success' => true, 'done' => true, 'imported' => 0]);

        $this->assertSame(0, $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()->songs()->count());
    }

    public function test_a_playlist_that_shrank_between_chunks_ends_where_spotify_says(): void
    {
        $songs = fn (int $from) => array_map(fn (int $i) => $this->item('t'.$i, 'Song '.$i), range($from, $from + 99));
        $pages = [
            0 => ['items' => $songs(0), 'total' => 250, 'next' => 'https://api.spotify.com/v1/next'],
            100 => ['items' => $songs(100), 'total' => 250, 'next' => 'https://api.spotify.com/v1/next'],
            // Songs taken off on Spotify meanwhile: offset 200 is past the end
            200 => ['items' => [], 'total' => 150, 'next' => null],
        ];
        Http::fake([
            'api.spotify.com/v1/playlists/pl1/items*' => function (Request $request) use ($pages) {
                parse_str((string) parse_url($request->url(), PHP_URL_QUERY), $query);

                return Http::response($pages[(int) ($query['offset'] ?? 0)]);
            },
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
        ]);
        $user = $this->connectedUser();
        $import = fn (int $offset) => $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => $offset])
            ->assertOk();

        $import(0)->assertJson(['success' => true, 'done' => false, 'imported' => 200, 'next_offset' => 200]);
        $import(200)->assertJson(['success' => true, 'done' => true, 'imported' => 0]);

        $this->assertSame(200, $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail()->songs()->count());
    }

    public function test_a_resync_whose_first_page_has_no_songs_in_it_leaves_the_mirror_alone(): void
    {
        // What Spotify answers, as the test says: songs; entries whose song is
        // under a key this code doesn't read, or isn't an object; none of a
        // playlist that has some
        $mode = 'songs';
        $tracks = [$this->item('t1', 'One'), $this->item('t2', 'Two')];
        Http::fake([
            'api.spotify.com/v1/playlists/pl1/items*' => function (Request $request) use (&$mode, $tracks) {
                return Http::response(match ($mode) {
                    'songs' => ['items' => $tracks, 'total' => 2, 'next' => null],
                    'unknown' => ['items' => [['is_local' => false, 'song' => ['id' => 't1']], ['is_local' => false, 'song' => ['id' => 't2']]], 'total' => 2, 'next' => null],
                    'strings' => ['items' => ['spotify:track:t1', 'spotify:track:t2'], 'total' => 2, 'next' => null],
                    'string items' => ['items' => [['is_local' => false, 'item' => 'spotify:track:t1'], ['is_local' => false, 'item' => 'spotify:track:t2']], 'total' => 2, 'next' => null],
                    'withheld' => ['items' => [], 'total' => 2, 'next' => null],
                });
            },
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
        ]);
        $user = $this->connectedUser();
        $import = fn () => $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])
            ->assertOk();

        $import()->assertJson(['success' => true, 'imported' => 2]);
        $mirror = $user->playlists()->where('slug', 'spotify-pl1')->firstOrFail();

        foreach (['unknown', 'strings', 'string items', 'withheld'] as $mode) {
            $import()->assertJson(['success' => false]);
            $this->assertSame(['One', 'Two'], $mirror->songs()->orderBy('position')->pluck('title')->all(), $mode);
        }
    }

    public function test_a_profile_spotify_wont_list_says_to_paste_each_playlist(): void
    {
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'app-token', 'expires_in' => 3600]),
            // Removed for apps on Spotify's Personal tier
            'api.spotify.com/v1/users/matei/playlists*' => Http::response(['error' => ['status' => 404, 'message' => 'Not found.']], 404),
        ]);

        $error = $this->actingAs($this->plainUser())
            ->postJson('/spotify-library', ['action' => 'plan', 'profile' => 'https://open.spotify.com/user/matei'])
            ->assertOk()
            ->assertJson(['success' => false])
            ->json('error');

        $this->assertStringContainsString('Paste each playlist’s link', $error);
        $this->assertStringNotContainsString('Is it public', $error);
    }
}

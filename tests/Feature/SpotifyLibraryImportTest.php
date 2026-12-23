<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\YoutubeMatch;
use Closure;
use Illuminate\Foundation\Testing\RefreshDatabase;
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
            $stubs["api.spotify.com/v1/playlists/{$id}/tracks*"] = $this->paged($tracks);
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

        $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'plan'])
            ->assertOk()
            ->assertJson(['success' => false]);

        Http::assertNothingSent();
    }

    public function test_plan_lists_liked_songs_then_every_playlist_in_spotify_order(): void
    {
        $this->fakeLibrary(
            liked: [$this->track('t1', 'One'), $this->track('t2', 'Two')],
            playlists: [
                ['id' => 'pl1', 'name' => 'Road Trip', 'tracks' => ['total' => 3]],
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
            $this->track('t1', 'Keep Me'),
            ['is_local' => true, 'track' => ['id' => null, 'type' => 'track', 'name' => 'Local File', 'artists' => [], 'album' => []]],
            ['is_local' => false, 'track' => ['id' => 'ep1', 'type' => 'episode', 'name' => 'Podcast', 'artists' => [], 'album' => []]],
            $this->track('t2', 'Also Me', 'Band'),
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
            'api.spotify.com/v1/playlists/pl1/tracks*' => $this->paged($tracks),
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
            'api.spotify.com/v1/playlists/pl1/tracks*' => Http::response(['error' => 'slow down'], 429, ['Retry-After' => '7']),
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
            ['id' => 'pl1', 'name' => 'Road Trip', 'owner' => ['id' => 'matei'], 'tracks' => ['total' => 3]],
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
        $tracks = [$this->track('t1', 'One'), $this->track('t2', 'Two')];
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'app-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/playlists/pl1/tracks*' => $this->paged($tracks),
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
            ->assertJson(['success' => false]);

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
}

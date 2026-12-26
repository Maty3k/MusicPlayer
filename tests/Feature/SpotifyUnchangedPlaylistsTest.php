<?php

namespace Tests\Feature;

use App\Models\Playlist;
use App\Models\User;
use Closure;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Import everything doesn't read again a playlist unchanged since it was
 * last imported in full: at Spotify (its version, snapshot_id) and in the
 * app (the mirror's tracks).
 */
class SpotifyUnchangedPlaylistsTest extends TestCase
{
    use RefreshDatabase;

    /**
     * What Spotify has: each playlist's name, version (null: none given) and
     * tracks, and the Liked Songs
     *
     * @var array<string, array{name: string, version: string|null, tracks: list<string>}>
     */
    private array $spotify = [];

    /** @var list<string> */
    private array $liked = [];

    /** Run as Spotify answers a playlist's name and version: to change it just after */
    private ?Closure $afterAbout = null;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.spotify.client_id' => 'client-id',
            'services.spotify.client_secret' => 'client-secret',
        ]);
        $this->spotify = [
            'pl1' => ['name' => 'Road Trip', 'version' => 'pl1-v1', 'tracks' => ['t1', 't2', 't3']],
            'pl2' => ['name' => 'Chill', 'version' => 'pl2-v1', 'tracks' => ['t4', 't5']],
        ];
        Http::preventStrayRequests();
        Http::fake(function (Request $request) {
            if (str_contains($request->url(), 'accounts.spotify.com')) {
                return Http::response(['access_token' => 'app-token', 'expires_in' => 3600]);
            }
            $path = (string) parse_url($request->url(), PHP_URL_PATH);
            parse_str((string) parse_url($request->url(), PHP_URL_QUERY), $query);
            if ($path === '/v1/me/tracks') {
                return $this->page(array_map(fn ($id) => ['track' => $this->track($id)], $this->liked), $query);
            }
            if ($path === '/v1/me/playlists' || $path === '/v1/users/matei/playlists') {
                $list = [];
                foreach ($this->spotify as $id => $playlist) {
                    $list[] = ['id' => $id, 'name' => $playlist['name'], 'owner' => ['id' => 'matei'],
                        'items' => ['total' => count($playlist['tracks'])]]
                        + ($playlist['version'] === null ? [] : ['snapshot_id' => $playlist['version']]);
                }

                return $this->page($list, $query);
            }
            if (preg_match('#^/v1/playlists/(\w+)/items$#', $path, $m)) {
                return $this->page(array_map(fn ($id) => ['item' => $this->track($id)], $this->spotify[$m[1]]['tracks']), $query);
            }
            if (preg_match('#^/v1/playlists/(\w+)$#', $path, $m)) {
                $playlist = $this->spotify[$m[1]];
                $about = ['name' => $playlist['name']] + ($playlist['version'] === null ? [] : ['snapshot_id' => $playlist['version']]);
                if ($this->afterAbout !== null) {
                    ($this->afterAbout)();
                }

                return Http::response($about);
            }

            return Http::response(['error' => ['status' => 404, 'message' => 'Not found']], 404);
        });
    }

    private function page(array $items, array $query)
    {
        $offset = (int) ($query['offset'] ?? 0);
        $limit = (int) ($query['limit'] ?? 50);

        return Http::response([
            'items' => array_slice($items, $offset, $limit),
            'total' => count($items),
            'next' => $offset + $limit < count($items) ? 'https://api.spotify.com/v1/next' : null,
        ]);
    }

    private function track(string $id): array
    {
        return ['id' => $id, 'type' => 'track', 'name' => 'Song '.$id, 'artists' => [['name' => 'Artist']],
            'album' => ['name' => 'Album', 'images' => []]];
    }

    private function user(bool $connected = true): User
    {
        $user = User::forceCreate([
            'name' => 'Importer',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
        ]);
        if ($connected) {
            $user->spotifyToken()->create([
                'access_token' => 'user-token',
                'refresh_token' => 'refresh-token',
                'expires_at' => now()->addHour(),
            ]);
        }

        return $user;
    }

    private function plan(User $user, array $body = ['action' => 'plan']): array
    {
        return $this->actingAs($user)->postJson('/spotify-library', $body)
            ->assertOk()->assertJson(['success' => true])->json();
    }

    /** The playlists a plan marks unchanged */
    private function unchanged(array $plan): array
    {
        return collect($plan['sources'])->where('unchanged', true)->pluck('id')->values()->all();
    }

    private function import(User $user, string $id, int $offset = 0, string $kind = 'playlist'): array
    {
        return $this->actingAs($user)
            ->postJson('/spotify-library', ['action' => 'import', 'kind' => $kind, 'id' => $id, 'offset' => $offset])
            ->assertOk()->json();
    }

    /** A source imported to the end, as the page does it */
    private function importAll(User $user, string $id, string $kind = 'playlist'): void
    {
        $offset = 0;
        do {
            $res = $this->import($user, $id, $offset, $kind);
            $this->assertTrue($res['success'], json_encode($res));
            $offset = $res['next_offset'];
        } while (! $res['done']);
    }

    private function mirror(User $user, string $id = 'pl1'): Playlist
    {
        return $user->playlists()->where('slug', 'spotify-'.$id)->firstOrFail();
    }

    public function test_a_playlist_imported_in_full_is_unchanged_until_spotify_changes_it(): void
    {
        $user = $this->user();
        $this->assertSame([], $this->unchanged($this->plan($user)));

        $this->importAll($user, 'pl1');
        $plan = $this->plan($user);
        $this->assertSame(['pl1'], $this->unchanged($plan));
        $this->assertSame([
            ['kind' => 'playlist', 'id' => 'pl1', 'name' => 'Road Trip', 'total' => 3, 'unchanged' => true],
            ['kind' => 'playlist', 'id' => 'pl2', 'name' => 'Chill', 'total' => 2],
        ], $plan['sources']);

        // Changed at Spotify: read again, and then unchanged again
        $this->spotify['pl1']['version'] = 'pl1-v2';
        $this->spotify['pl1']['tracks'][] = 't6';
        $this->assertSame([], $this->unchanged($this->plan($user)));
        $this->importAll($user, 'pl1');
        $this->assertSame(['Song t1', 'Song t2', 'Song t3', 'Song t6'], $this->mirror($user)->songs()->pluck('title')->all());
        $this->assertSame(['pl1'], $this->unchanged($this->plan($user)));

        // Another account's mirrors are its own
        $this->assertSame([], $this->unchanged($this->plan($this->user())));
    }

    public function test_a_playlist_changed_at_spotify_while_it_was_read_is_read_again(): void
    {
        $user = $this->user();
        // Spotify gives the version, then the playlist changes before its
        // songs are read: the mirror has the new songs under the old version
        $this->afterAbout = function () {
            $this->afterAbout = null;
            $this->spotify['pl1']['version'] = 'pl1-v2';
            $this->spotify['pl1']['tracks'][] = 't6';
        };
        $this->importAll($user, 'pl1');
        $this->assertSame(4, $this->mirror($user)->songs()->count());

        $this->assertSame([], $this->unchanged($this->plan($user)));
        $this->importAll($user, 'pl1');
        $this->assertSame(['pl1'], $this->unchanged($this->plan($user)));
    }

    public function test_a_mirror_changed_in_the_app_is_read_again(): void
    {
        $user = $this->user();
        $save = fn (array $body) => $this->actingAs($user)->postJson('/save-music', $body)->assertOk()->assertJson(['success' => true]);

        // A song taken out
        $this->importAll($user, 'pl1');
        $save(['action' => 'delete', 'playlist' => 'spotify-pl1', 'index' => 1, 'key' => 'sp:t2']);
        $this->assertSame([], $this->unchanged($this->plan($user)));

        // The songs put in another order
        $this->importAll($user, 'pl1');
        $this->assertSame(['pl1'], $this->unchanged($this->plan($user)));
        $save(['action' => 'reorder', 'playlist' => 'spotify-pl1', 'order' => [2, 0, 1], 'keys' => ['sp:t1', 'sp:t2', 'sp:t3']]);
        $this->assertSame([], $this->unchanged($this->plan($user)));

        // A song added to it
        $this->importAll($user, 'pl1');
        $this->assertSame(['pl1'], $this->unchanged($this->plan($user)));
        $save(['action' => 'add', 'playlist' => 'spotify-pl1', 'song' => ['title' => 'Added', 'artist' => 'Here', 'youtube_id' => 'abcdefghijk']]);
        $this->assertSame([], $this->unchanged($this->plan($user)));

        // Read again, it is as Spotify has it
        $this->importAll($user, 'pl1');
        $this->assertSame(['Song t1', 'Song t2', 'Song t3'], $this->mirror($user)->songs()->pluck('title')->all());
        $this->assertSame(['pl1'], $this->unchanged($this->plan($user)));
    }

    public function test_an_import_cut_short_is_read_again(): void
    {
        $user = $this->user();

        // By the library's ceilings
        config(['library.playlist_songs' => 2]);
        $res = $this->import($user, 'pl1');
        $this->assertStringContainsString('No room', $res['error']);
        $this->assertSame([], $this->unchanged($this->plan($user)));
        config(['library.playlist_songs' => 5000]);

        // Left before its end (one chunk of two), then finished
        $this->spotify['pl2']['tracks'] = array_map(fn ($n) => 'x'.$n, range(1, 201));
        $first = $this->import($user, 'pl2');
        $this->assertFalse($first['done']);
        $this->assertSame([], $this->unchanged($this->plan($user)));
        $this->assertTrue($this->import($user, 'pl2', $first['next_offset'])['done']);
        $this->assertSame(['pl2'], $this->unchanged($this->plan($user)));

        // Begun again and left: the mirror was emptied and filled again in
        // part, so it is read again though Spotify has the same version
        $this->assertFalse($this->import($user, 'pl2')['done']);
        $this->assertNull($this->mirror($user, 'pl2')->spotify_synced);
        $this->assertSame([], $this->unchanged($this->plan($user)));
    }

    public function test_liked_songs_are_always_read(): void
    {
        $user = $this->user();
        $this->liked = ['t7', 't8'];
        $this->importAll($user, '', 'liked');
        $this->importAll($user, 'pl1');

        $plan = $this->plan($user);
        $this->assertSame(['kind' => 'liked', 'id' => '', 'name' => 'Liked Songs', 'total' => 2], $plan['sources'][0]);
        $this->assertSame(['pl1'], $this->unchanged($plan));
    }

    public function test_a_public_profiles_unchanged_playlists_are_marked_too(): void
    {
        $user = $this->user(connected: false);
        $this->importAll($user, 'pl2');

        $plan = $this->plan($user, ['action' => 'plan', 'profile' => 'https://open.spotify.com/user/matei']);
        $this->assertSame(['pl2'], $this->unchanged($plan));
    }

    public function test_an_unchanged_playlist_takes_its_name_from_spotify(): void
    {
        $user = $this->user();
        $this->importAll($user, 'pl1');
        $this->mirror($user)->update(['color' => '#123456']);

        // Spotify's docs don't say a rename makes a new version: the mirror
        // takes the name as an import would give it, and keeps its colour
        $this->spotify['pl1']['name'] = 'Road Trip 2027';
        $this->assertSame(['pl1'], $this->unchanged($this->plan($user)));
        $this->assertSame('Road Trip 2027', $this->mirror($user)->name);
        $this->assertSame('#123456', $this->mirror($user)->color);
    }

    public function test_a_playlist_spotify_gives_no_version_for_is_always_read(): void
    {
        $user = $this->user();
        $this->spotify['pl1']['version'] = null;
        $this->importAll($user, 'pl1');
        $this->assertNull($this->mirror($user)->spotify_synced);
        $this->assertSame([], $this->unchanged($this->plan($user)));

        // Imported with a version, then listed without one
        $this->spotify['pl1']['version'] = 'pl1-v1';
        $this->importAll($user, 'pl1');
        $this->spotify['pl1']['version'] = null;
        $this->assertSame([], $this->unchanged($this->plan($user)));
    }
}

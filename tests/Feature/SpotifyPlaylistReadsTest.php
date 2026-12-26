<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\SpotifyApi;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

/**
 * The import window's reads of Spotify playlists ("Your playlists", a
 * pasted playlist link, a row of "Your playlists") as Spotify's Web API has
 * them since its February 2026 changes: a playlist's songs come from
 * /playlists/{id}/items, each under "item" (under "track" before), and its
 * count is "items.total" ("tracks.total" before). Spotify's own playlists
 * keep their songs from apps on its Personal tier.
 */
class SpotifyPlaylistReadsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.spotify.client_id' => 'client-id',
            'services.spotify.client_secret' => 'client-secret',
        ]);
        Http::preventStrayRequests();
    }

    private function connectedUser(): User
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
            'expires_at' => now()->addHour(),
        ]);

        return $user;
    }

    private function song(string $id, string $title): array
    {
        return [
            'id' => $id, 'type' => 'track', 'name' => $title, 'duration_ms' => 200000,
            'artists' => [['name' => 'Artist'], null, ['name' => 'Guest']],
            'album' => ['name' => 'Album', 'images' => [['url' => "https://i.scdn.co/{$id}/640", 'width' => 640], ['url' => "https://i.scdn.co/{$id}/64", 'width' => 64]]],
        ];
    }

    /** A playlist's entries as /items gives them: one of each kind there is. */
    private function entries(): array
    {
        return [
            ['is_local' => false, 'item' => $this->song('t1', 'New Shape')],
            ['is_local' => false, 'track' => $this->song('t2', 'Old Shape')],
            ['is_local' => true, 'item' => ['id' => null, 'type' => 'track', 'name' => 'Local File', 'is_local' => true, 'artists' => [], 'album' => []]],
            ['is_local' => false, 'item' => ['id' => 'ep1', 'type' => 'episode', 'name' => 'Podcast']],
            ['is_local' => false, 'item' => null],
            null,
        ];
    }

    public function test_your_playlists_counts_their_songs_and_leaves_out_spotifys_own(): void
    {
        Http::fake([
            'api.spotify.com/v1/me/playlists*' => Http::response(['items' => [
                ['id' => 'pl1', 'name' => 'Road Trip', 'items' => ['total' => 3], 'owner' => ['id' => 'me', 'display_name' => 'Me'], 'images' => [['url' => 'https://i.scdn.co/pl1']]],
                ['id' => 'pl2', 'name' => 'Focus', 'tracks' => ['total' => 12], 'owner' => ['id' => 'friend', 'display_name' => 'Friend']],
                ['id' => 'dw', 'name' => 'Discover Weekly', 'items' => ['total' => 30], 'owner' => ['id' => 'spotify', 'display_name' => 'Spotify']],
                null,
                ['name' => 'No id'],
            ], 'next' => null]),
        ]);

        $playlists = $this->actingAs($this->connectedUser())
            ->getJson('/spotify?action=playlists')
            ->assertOk()
            ->assertJson(['success' => true])
            ->json('playlists');

        $this->assertSame([
            ['id' => 'pl1', 'name' => 'Road Trip', 'image' => 'https://i.scdn.co/pl1', 'tracks' => 3, 'owner' => 'Me'],
            ['id' => 'pl2', 'name' => 'Focus', 'image' => '', 'tracks' => 12, 'owner' => 'Friend'],
        ], $playlists);
    }

    public function test_a_playlist_link_reads_its_songs_from_items_and_keeps_only_plain_tracks(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/PL1?*' => Http::response(['name' => 'Mix', 'images' => [['url' => 'https://i.scdn.co/mix']], 'owner' => ['id' => 'me']]),
            'api.spotify.com/v1/playlists/PL1/items*' => Http::response(['items' => $this->entries(), 'total' => 6, 'next' => null]),
        ]);

        $res = $this->actingAs($this->connectedUser())->postJson('/spotify', [
            'action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1?si=x',
        ])->assertOk()->assertJson(['success' => true, 'name' => 'Mix', 'total' => 2, 'playlistTotal' => 6, 'incomplete' => false]);

        $this->assertSame([
            ['title' => 'New Shape', 'artist' => 'Artist, Guest', 'album' => 'Album', 'cover' => 'https://i.scdn.co/t1/640', 'spotify_id' => 't1', 'duration_ms' => 200000],
            ['title' => 'Old Shape', 'artist' => 'Artist, Guest', 'album' => 'Album', 'cover' => 'https://i.scdn.co/t2/640', 'spotify_id' => 't2', 'duration_ms' => 200000],
        ], $res->json('songs'));
        // Only fields whose names Spotify left alone; the songs without a filter
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/v1/playlists/PL1?') && $request['fields'] === 'name,images,owner.id');
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/v1/playlists/PL1/items')
            && ! isset($request['fields']) && ($request['additional_types'] ?? null) === 'track,episode');
        Http::assertNotSent(fn (Request $request) => preg_match('#/v1/playlists/[^/?]+/tracks#', $request->url()) === 1);
    }

    public function test_a_link_to_a_playlist_of_only_local_files_and_episodes_says_none_can_come_here(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/PL1?*' => Http::response(['name' => 'Odds', 'images' => [], 'owner' => ['id' => 'me']]),
            'api.spotify.com/v1/playlists/PL1/items*' => Http::response(['items' => array_slice($this->entries(), 2), 'total' => 4, 'next' => null]),
        ]);

        $error = $this->actingAs($this->connectedUser())->postJson('/spotify', [
            'action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1',
        ])->assertOk()->assertJson(['success' => false])->json('error');

        $this->assertStringContainsString('only local files, podcast episodes', $error);
        $this->assertStringNotContainsString('didn’t share', $error);
    }

    public function test_a_link_whose_songs_spotify_refuses_the_apps_own_token_says_so(): void
    {
        // An account without Spotify linked reads with the app's own token.
        // Spotify's docs list a signed-in account's permission for a
        // playlist's songs (playlist-read-private), which that token can't
        // have, so Spotify may refuse it.
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'app-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/playlists/PL1?*' => Http::response(['name' => 'Mix', 'images' => [], 'owner' => ['id' => 'someone']]),
            'api.spotify.com/v1/playlists/PL1/items*' => Http::response(['error' => ['status' => 403, 'message' => 'Forbidden']], 403),
            'api.spotify.com/v1/playlists/PL2?*' => Http::response(['error' => ['status' => 401, 'message' => 'Unauthorized']], 401),
            // What Spotify's Personal tier answers an account its owner hasn't added
            'api.spotify.com/v1/playlists/PL3?*' => Http::response('Check settings on https://developer.spotify.com/dashboard, the user may not be registered.', 403),
        ]);
        $user = $this->connectedUser();
        $user->spotifyToken()->delete();

        $error = $this->actingAs($user)->postJson('/spotify', [
            'action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1',
        ])->assertOk()->assertJson(['success' => false])->json('error');
        $this->assertStringContainsString('didn’t share', $error);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/v1/playlists/PL1/items') && $request->hasHeader('Authorization', 'Bearer app-token'));

        foreach (['PL2', 'PL3'] as $id) {
            $this->actingAs($user)->postJson('/spotify', [
                'action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/'.$id,
            ])->assertOk()->assertJson(['success' => false, 'error' => 'Spotify didn’t let this app read that playlist.']);
        }
    }

    public function test_a_link_and_a_row_of_your_playlists_say_why_there_was_no_token_to_read_them_with(): void
    {
        // Read with the app's own token (no Spotify linked), or with it after
        // a token Spotify couldn't refresh. Spotify's token service failing
        // or busy just then passes, so they say to try again; the server's
        // keys refused or missing don't, so they say what to fix.
        $answer = null;
        $asked = 0;
        Http::fake(['accounts.spotify.com/*' => function () use (&$answer, &$asked) {
            $asked++;

            return $answer();
        }]);
        $plain = $this->connectedUser();
        $plain->spotifyToken()->delete();
        $expired = $this->connectedUser();
        $expired->spotifyToken->update(['expires_at' => now()->subMinute()]);
        $reads = [
            ['action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1'],
            ['action' => 'playlist_tracks', 'playlist_id' => 'PL1'],
        ];
        $tryAgain = 'Spotify couldn’t read that playlist just now. Try again in a moment.';
        $answers = [
            [fn () => Http::response('upstream connect error', 503), $tryAgain],
            [fn () => Http::response('', 429), $tryAgain],
            [fn () => throw new ConnectionException('cURL error 28: Operation timed out'), $tryAgain],
            [fn () => Http::response(['token_type' => 'Bearer'], 200), $tryAgain],
            // Something in front of Spotify answering with an empty token:
            // none to read with, rather than a request sent without one
            [fn () => Http::response(['access_token' => '', 'token_type' => 'Bearer'], 200), $tryAgain],
            // Not about the keys either: a page from something in front of
            // Spotify, or an OAuth error that names no client
            [fn () => Http::response('<html><body>Access denied</body></html>', 403), $tryAgain],
            [fn () => Http::response(['error' => 'invalid_request', 'error_description' => 'Invalid request'], 400), $tryAgain],
            [fn () => Http::response(['error' => 'unauthorized_client', 'error_description' => 'Unauthorized client'], 400), 'Spotify rejected this server\'s credentials (see the log). Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.'],
            [fn () => Http::response(['error' => 'invalid_client', 'error_description' => 'Invalid client'], 400), 'Spotify rejected this server\'s credentials (see the log). Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.'],
            [fn () => Http::response(['error' => 'invalid_client', 'error_description' => 'Invalid client secret'], 401, ['WWW-Authenticate' => 'Basic realm="spotify"']), 'Spotify rejected this server\'s credentials (see the log). Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.'],
        ];
        foreach ($answers as [$fail, $error]) {
            $answer = $fail;
            foreach ([$plain, $expired] as $user) {
                foreach ($reads as $read) {
                    $this->actingAs($user->fresh())->postJson('/spotify', $read)->assertOk()
                        ->assertExactJson(['success' => false, 'error' => $error]);
                }
            }
        }

        // The secret unset while the client id is set: Spotify isn't asked
        config(['services.spotify.client_secret' => null]);
        $asked = 0;
        foreach ($reads as $read) {
            $this->actingAs($plain->fresh())->postJson('/spotify', $read)->assertOk()
                ->assertExactJson(['success' => false, 'error' => 'Spotify is not set up on this server yet: add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET to its environment.']);
        }
        $this->assertSame(0, $asked);
    }

    public function test_a_link_to_one_of_spotifys_own_playlists_says_so_without_asking_for_its_songs(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/DW1?*' => Http::response(['name' => 'Discover Weekly', 'images' => [], 'owner' => ['id' => 'spotify']]),
        ]);

        $error = $this->actingAs($this->connectedUser())->postJson('/spotify', [
            'action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/DW1',
        ])->assertOk()->assertJson(['success' => false])->json('error');

        $this->assertStringContainsString('its own playlists', $error);
        Http::assertNotSent(fn (Request $request) => str_contains($request->url(), '/items'));
    }

    public function test_your_playlists_says_so_when_spotify_refuses_them(): void
    {
        // An account the app's owner hasn't added: Spotify's Personal tier
        // answers every request with a plain-text 403
        Http::fake([
            'api.spotify.com/v1/me/playlists*' => Http::response('Check settings on https://developer.spotify.com/dashboard, the user may not be registered.', 403),
        ]);

        $this->actingAs($this->connectedUser())
            ->getJson('/spotify?action=playlists')
            ->assertOk()
            ->assertExactJson(['success' => false, 'error' => 'Could not read your Spotify playlists.', 'refused' => true]);
    }

    public function test_your_playlists_says_whether_spotify_refused_the_token_or_only_failed(): void
    {
        // A token Spotify turns down (401) is a refusal, as its 403 is:
        // connecting again may help. A failure, a busy Spotify, or none in
        // time (0) isn't.
        // (A 401 refreshes the token and asks once more: Spotify still says
        // no here)
        $status = 0;
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'fresh-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/me/playlists*' => function () use (&$status) {
                if ($status === 0) {
                    throw new ConnectionException('cURL error 28: Operation timed out');
                }

                return Http::response(['error' => ['status' => $status, 'message' => 'stand-in']], $status);
            },
        ]);
        // (A 429 says Spotify's own sentence: SpotifyLimitsTest)
        foreach ([401 => true, 403 => true, 404 => false, 500 => false, 502 => false, 0 => false] as $status => $refused) {
            $this->actingAs($this->connectedUser())
                ->getJson('/spotify?action=playlists')
                ->assertOk()
                ->assertExactJson(['success' => false, 'error' => 'Could not read your Spotify playlists.', 'refused' => $refused]);
        }
    }

    public function test_your_playlists_says_to_connect_again_only_when_spotify_wont_refresh_the_token(): void
    {
        // An expired token: Spotify refusing to refresh it (access taken back
        // under the Spotify account's Apps) is a refusal, as no token at all
        // is; its token service failing, busy or slow just then isn't
        $notConnected = ['success' => false, 'error' => 'Not connected', 'refused' => true];
        // Spotify won't refresh it: the connection has ended, and is said to
        $ended = ['success' => false, 'error' => SpotifyApi::ENDED.' Connect Spotify again in Settings → Account.', 'refused' => true, 'ended' => true];
        $failed = ['success' => false, 'error' => 'Could not read your Spotify playlists.', 'refused' => false];
        $keys = ['success' => false, 'error' => 'Spotify rejected this server\'s credentials (see the log). Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.', 'refused' => false, 'keys' => true];
        $answer = null;
        Http::fake(['accounts.spotify.com/*' => function () use (&$answer) {
            return $answer();
        }]);
        $cases = [
            'invalid_grant' => [fn () => Http::response(['error' => 'invalid_grant', 'error_description' => 'Refresh token revoked'], 400), $ended],
            '503' => [fn () => Http::response('upstream connect error', 503), $failed],
            '429' => [fn () => Http::response('', 429), $failed],
            'timeout' => [fn () => throw new ConnectionException('cURL error 28: Operation timed out'), $failed],
            '403 page' => [fn () => Http::response('<html><body>Access denied</body></html>', 403), $failed],
            'invalid_request' => [fn () => Http::response(['error' => 'invalid_request', 'error_description' => 'Invalid request'], 400), $failed],
            // The server's keys turned down: neither connecting nor trying
            // again helps, so it says what to fix, in the server's words
            'invalid_client' => [fn () => Http::response(['error' => 'invalid_client', 'error_description' => 'Invalid client'], 400), $keys],
            'unauthorized_client' => [fn () => Http::response(['error' => 'unauthorized_client', 'error_description' => 'Unauthorized client'], 400), $keys],
        ];
        foreach ($cases as $label => [$fail, $expected]) {
            $answer = $fail;
            $user = $this->connectedUser();
            $user->spotifyToken()->update(['expires_at' => now()->subMinutes(5)]);
            $this->actingAs($user)->getJson('/spotify?action=playlists')->assertOk()->assertExactJson($expected);
        }

        $user = $this->connectedUser();
        $user->spotifyToken()->delete();
        $this->actingAs($user->fresh())->getJson('/spotify?action=playlists')->assertOk()->assertExactJson($notConnected);

        // Kept without a refresh token: nothing to refresh it with, so
        // connecting again is what helps, and Spotify isn't asked
        $asked = 0;
        $answer = function () use (&$asked) {
            $asked++;

            return Http::response('', 500);
        };
        $user = $this->connectedUser();
        // Through the model, as the callback stores it: the column is encrypted
        $user->spotifyToken->update(['expires_at' => now()->subMinutes(5), 'refresh_token' => '']);
        $this->actingAs($user)->getJson('/spotify?action=playlists')->assertOk()->assertExactJson($ended);
        $this->assertSame(0, $asked);

        // The secret unset while the client id is set: Spotify isn't asked,
        // and it says what to set
        config(['services.spotify.client_secret' => null]);
        $user = $this->connectedUser();
        $user->spotifyToken->update(['expires_at' => now()->subMinutes(5)]);
        $this->actingAs($user)->getJson('/spotify?action=playlists')->assertOk()
            ->assertExactJson(['success' => false, 'error' => 'Spotify is not set up on this server yet: add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET to its environment.', 'refused' => false, 'keys' => true]);
        $this->assertSame(0, $asked);
    }

    public function test_your_playlists_keeps_the_first_page_when_a_later_one_fails(): void
    {
        $fifty = [];
        for ($i = 0; $i < 50; $i++) {
            $fifty[] = ['id' => 'p'.$i, 'name' => 'P'.$i, 'items' => ['total' => 1], 'owner' => ['id' => 'me', 'display_name' => 'Me']];
        }
        Http::fake([
            'api.spotify.com/v1/me/playlists*' => fn (Request $request) => (int) ($request['offset'] ?? 0) === 0
                ? Http::response(['items' => $fifty, 'next' => 'https://api.spotify.com/v1/me/playlists?offset=50&limit=50', 'total' => 60])
                : Http::response('', 502),
        ]);

        $playlists = $this->actingAs($this->connectedUser())
            ->getJson('/spotify?action=playlists')
            ->assertOk()
            ->assertJson(['success' => true])
            ->json('playlists');
        $this->assertCount(50, $playlists);
    }

    public function test_your_playlists_with_none_is_an_empty_list(): void
    {
        Http::fake([
            'api.spotify.com/v1/me/playlists*' => Http::response(['items' => [], 'next' => null]),
        ]);

        $this->actingAs($this->connectedUser())
            ->getJson('/spotify?action=playlists')
            ->assertOk()
            ->assertExactJson(['success' => true, 'playlists' => []]);
    }

    public function test_a_wait_of_one_second_is_said_in_the_singular(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/PL1?*' => Http::response('', 429, ['Retry-After' => '1']),
        ]);

        $this->actingAs($this->connectedUser())->postJson('/spotify', [
            'action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1',
        ])->assertOk()->assertJson(['success' => false, 'retry_after' => 1,
            'error' => 'Spotify is busy right now. Try again in 1 second.']);
    }

    public function test_a_busy_spotify_on_the_playlists_details_says_try_again(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/PL1?*' => Http::response('', 429, ['Retry-After' => '9']),
        ]);

        $res = $this->actingAs($this->connectedUser())->postJson('/spotify', [
            'action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1',
        ])->assertOk()->assertJson(['success' => false, 'retry_after' => 9]);

        $this->assertStringContainsString('busy', $res->json('error'));
        $this->assertStringNotContainsString('public', $res->json('error'));
    }

    public function test_a_link_whose_entries_carry_no_songs_isnt_an_empty_playlist(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/PL1?*' => Http::response(['name' => 'Mix', 'images' => [], 'owner' => ['id' => 'me']]),
            'api.spotify.com/v1/playlists/PL1/items*' => Http::response(['items' => [['is_local' => false, 'song' => ['id' => 't1']]], 'total' => 1, 'next' => null]),
        ]);

        $res = $this->actingAs($this->connectedUser())->postJson('/spotify', [
            'action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1',
        ])->assertOk()->assertJson(['success' => false]);

        $this->assertStringContainsString('Couldn’t read', $res->json('error'));
    }

    public function test_a_row_of_your_playlists_reads_its_songs(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/PL1/items*' => Http::response(['items' => $this->entries(), 'total' => 6, 'next' => null]),
        ]);

        $songs = $this->actingAs($this->connectedUser())
            ->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => 'PL1'])
            ->assertOk()
            ->assertJson(['success' => true])
            ->json('songs');

        $this->assertSame(['New Shape', 'Old Shape'], array_column($songs, 'title'));
    }

    public function test_a_row_spotify_wont_read_says_so_instead_of_showing_no_songs(): void
    {
        Http::fake([
            // A 401 refreshes the token and asks once more
            'accounts.spotify.com/*' => Http::response(['access_token' => 'fresh-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/playlists/PL404/items*' => Http::response(['error' => ['status' => 404, 'message' => 'Not found.']], 404),
            'api.spotify.com/v1/playlists/PL401/items*' => Http::response(['error' => ['status' => 401, 'message' => 'The access token expired']], 401),
            'api.spotify.com/v1/playlists/PLS/items*' => Http::response(['items' => [['is_local' => false, 'item' => 'spotify:track:t1']], 'total' => 1, 'next' => null]),
            'api.spotify.com/v1/playlists/PL0/items*' => Http::response(['items' => [], 'total' => 7, 'next' => null]),
            'api.spotify.com/v1/playlists/PL500/items*' => Http::response('', 502),
            'api.spotify.com/v1/playlists/PL429/items*' => Http::response('', 429, ['Retry-After' => '4']),
            'api.spotify.com/v1/playlists/PLX/items*' => Http::response(['items' => [['is_local' => true, 'item' => ['type' => 'track', 'is_local' => true]]], 'total' => 1, 'next' => null]),
            'api.spotify.com/v1/playlists/PLE/items*' => Http::response(['items' => [], 'total' => 0, 'next' => null]),
        ]);
        $user = $this->connectedUser();
        $row = fn (string $id) => $this->actingAs($user)->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => $id])->assertOk();

        // Spotify said no, or sent none of a playlist that has some
        $row('PL404')->assertJson(['success' => false, 'error' => 'Spotify didn’t share this playlist’s songs with this app.']);
        $row('PL401')->assertJson(['success' => false, 'error' => 'Spotify didn’t share this playlist’s songs with this app.']);
        $row('PL0')->assertJson(['success' => false, 'error' => 'Spotify didn’t share this playlist’s songs with this app.']);
        // Spotify failed: try again
        $row('PL500')->assertJson(['success' => false, 'error' => 'Couldn’t read this playlist’s songs from Spotify. Try again in a minute.']);
        // Entries in a shape this code doesn't read: not "none can come here"
        $row('PLS')->assertJson(['success' => false, 'error' => 'Couldn’t read this playlist’s songs from Spotify. Try again in a minute.']);
        // Nothing that can come here, and a playlist that is empty
        $this->assertStringContainsString('only local files', $row('PLX')->assertJson(['success' => false])->json('error'));
        $row('PLE')->assertJson(['success' => true, 'songs' => []]);
        // Spotify asking for fewer requests: said, with its wait (last, as
        // every playlist's songs then wait those seconds: SpotifyLimitsTest)
        $row('PL429')->assertJson(['success' => false, 'error' => 'Spotify is busy right now. Try again in 4 seconds.', 'retry_after' => 4]);
    }

    public function test_a_row_reads_songs_without_a_count_and_skips_ones_without_a_name(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/PL1/items*' => Http::response(['items' => [
                ['is_local' => false, 'item' => $this->song('t1', 'Named')],
                ['is_local' => false, 'item' => ['name' => '  '] + $this->song('t2', 'x')],
            ], 'next' => null]),
            'api.spotify.com/v1/playlists/PL0/items*' => Http::response(['items' => [], 'next' => null]),
        ]);
        $user = $this->connectedUser();
        $row = fn (string $id) => $this->actingAs($user)->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => $id])->assertOk();

        $this->assertSame(['Named'], array_column($row('PL1')->assertJson(['success' => true])->json('songs'), 'title'));
        $row('PL0')->assertJson(['success' => true, 'songs' => []]);
    }

    public function test_a_failed_read_is_logged_with_spotifys_answer_and_without_the_token(): void
    {
        Log::spy();
        Http::fake([
            'api.spotify.com/v1/playlists/PL1/items*' => Http::response(['error' => [
                'status' => 403, 'message' => 'Check settings on https://developer.spotify.com/dashboard, the user may not be registered.',
            ]], 403),
        ]);

        $this->actingAs($this->connectedUser())
            ->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => 'PL1'])
            ->assertOk()
            ->assertJson(['success' => false]);

        Log::shouldHaveReceived('warning')->withArgs(function (string $message, array $context) {
            $flat = (string) json_encode($context);

            return $message === 'Spotify request failed'
                && $context['path'] === '/v1/playlists/PL1/items'
                && $context['status'] === 403
                && str_contains($context['body'], 'may not be registered')
                && ! str_contains($flat, 'user-token') && ! str_contains($flat, 'offset');
        })->once();
    }

    public function test_a_row_id_that_isnt_a_playlist_id_is_refused_before_spotify(): void
    {
        Http::fake();

        foreach (['../me/tracks', 'PL1/items?x=1', str_repeat('a', 65)] as $id) {
            $this->actingAs($this->connectedUser())
                ->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => $id])
                ->assertOk()
                ->assertJson(['success' => false]);
        }
        $this->actingAs($this->connectedUser())
            ->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => ['PL1']])
            ->assertOk()
            ->assertJson(['success' => false]);

        Http::assertNothingSent();
    }
}

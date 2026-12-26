<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\SpotifyApi;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Spotify's tokens as its docs ask (developer.spotify.com, Access token and
 * Refreshing tokens): a read answered 401 gets a new token (the account's
 * refreshed, or a new one of the app's) and one more try, and a refresh
 * Spotify refuses (invalid_grant: six months after connecting, or access
 * taken back) ends the connection: the stored token goes, and the read says
 * so, once, rather than reading quietly with the app's own token.
 */
class SpotifyTokensTest extends TestCase
{
    use RefreshDatabase;

    private const ENDED = SpotifyApi::ENDED.' Connect Spotify again in Settings → Account.';

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.spotify.client_id' => 'client-id',
            'services.spotify.client_secret' => 'client-secret',
        ]);
        Http::preventStrayRequests();
    }

    private function connectedUser(bool $expired = false): User
    {
        $user = User::forceCreate([
            'name' => 'Listener',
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

    private function plainUser(): User
    {
        return User::forceCreate([
            'name' => 'Visitor',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
        ]);
    }

    private static function by(Request $request, string $token): bool
    {
        return $request->hasHeader('Authorization', 'Bearer '.$token);
    }

    private static function refused()
    {
        return Http::response(['error' => ['status' => 401, 'message' => 'The access token expired']], 401);
    }

    private static function revoked()
    {
        return Http::response(['error' => 'invalid_grant', 'error_description' => 'Refresh token revoked'], 400);
    }

    private function entry(string $id): array
    {
        return ['is_local' => false, 'item' => ['id' => $id, 'type' => 'track', 'name' => "Song $id", 'duration_ms' => 1000,
            'artists' => [['name' => 'Artist']], 'album' => ['name' => 'Album', 'images' => []]]];
    }

    private function sent(string $part): int
    {
        return count(Http::recorded(fn (Request $request) => str_contains($request->url(), $part)));
    }

    public function test_a_401_refreshes_the_accounts_token_and_reads_once_more(): void
    {
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'fresh-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/me/playlists*' => fn (Request $request) => self::by($request, 'fresh-token')
                ? Http::response(['items' => [['id' => 'PL1', 'name' => 'Mix', 'owner' => ['id' => 'me'], 'items' => ['total' => 3]]], 'next' => null])
                : self::refused(),
        ]);
        $user = $this->connectedUser();

        $this->actingAs($user)->getJson('/spotify?action=playlists')->assertOk()
            ->assertJson(['success' => true, 'playlists' => [['id' => 'PL1']]]);

        $this->assertSame(1, $this->sent('accounts.spotify.com'));
        $this->assertSame(2, $this->sent('/me/playlists'));
        $this->assertSame('fresh-token', $user->spotifyToken()->firstOrFail()->access_token);
    }

    public function test_a_second_401_is_the_answer(): void
    {
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'fresh-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/me/playlists*' => self::refused(),
        ]);

        $this->actingAs($this->connectedUser())->getJson('/spotify?action=playlists')->assertOk()
            ->assertExactJson(['success' => false, 'error' => 'Could not read your Spotify playlists.', 'refused' => true]);

        $this->assertSame(1, $this->sent('accounts.spotify.com'));
        $this->assertSame(2, $this->sent('/me/playlists'));
    }

    public function test_the_apps_own_token_is_renewed_too(): void
    {
        $given = 0;
        Http::fake([
            'accounts.spotify.com/*' => function () use (&$given) {
                $given++;

                return Http::response(['access_token' => "app-token-$given", 'expires_in' => 3600]);
            },
            'api.spotify.com/v1/playlists/PL1?*' => fn (Request $request) => self::by($request, 'app-token-2')
                ? Http::response(['name' => 'Mix', 'images' => [], 'owner' => ['id' => 'me']])
                : self::refused(),
            'api.spotify.com/v1/playlists/PL1/items*' => fn (Request $request) => self::by($request, 'app-token-2')
                ? Http::response(['items' => [$this->entry('t1')], 'total' => 1, 'next' => null])
                : self::refused(),
        ]);

        $this->actingAs($this->plainUser())->postJson('/spotify', ['action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1'])->assertOk()
            ->assertJson(['success' => true, 'name' => 'Mix', 'total' => 1]);

        // A new app token once, then every read with it
        $this->assertSame(2, $given);
    }

    public function test_the_pages_after_a_renewal_are_read_with_the_new_token(): void
    {
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'fresh-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/playlists/PL1/items*' => function (Request $request) {
                if (! self::by($request, 'fresh-token')) {
                    return self::refused();
                }

                return str_contains($request->url(), 'offset=100')
                    ? Http::response(['items' => [$this->entry('t2')], 'total' => 2, 'next' => null])
                    : Http::response(['items' => [$this->entry('t1')], 'total' => 2, 'next' => 'https://api.spotify.com/v1/playlists/PL1/items?offset=100']);
            },
        ]);

        $this->actingAs($this->connectedUser())->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => 'PL1'])->assertOk()
            ->assertJson(['success' => true])->assertJsonCount(2, 'songs');

        $this->assertSame(1, $this->sent('accounts.spotify.com'));
        // The first page twice (turned down, then read), the second once
        $this->assertSame(3, $this->sent('/playlists/PL1/items'));
    }

    public function test_the_library_import_renews_the_token_it_was_given(): void
    {
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'fresh-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/me/tracks*' => fn (Request $request) => self::by($request, 'fresh-token')
                ? Http::response(['items' => [['added_at' => '2026-01-01T00:00:00Z', 'track' => $this->entry('t1')['item']]], 'total' => 1, 'next' => null])
                : self::refused(),
        ]);
        $user = $this->connectedUser();

        $this->actingAs($user)->postJson('/spotify-library', ['action' => 'import', 'kind' => 'liked', 'offset' => 0])->assertOk()
            ->assertJson(['success' => true, 'imported' => 1, 'done' => true]);

        $this->assertSame(1, $this->sent('accounts.spotify.com'));
    }

    public function test_a_401_whose_refresh_spotify_refuses_ends_the_connection_and_says_so(): void
    {
        Http::fake([
            'accounts.spotify.com/*' => self::revoked(),
            'api.spotify.com/*' => self::refused(),
        ]);

        // "Your playlists", a row's songs, Import everything, and Settings
        $user = $this->connectedUser();
        $this->actingAs($user)->getJson('/spotify?action=playlists')->assertOk()
            ->assertExactJson(['success' => false, 'error' => self::ENDED, 'refused' => true, 'ended' => true]);
        $this->assertFalse($user->spotifyToken()->exists());

        $this->actingAs($this->connectedUser())->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => 'PL1'])->assertOk()
            ->assertExactJson(['success' => false, 'error' => self::ENDED, 'refused' => true, 'ended' => true]);

        $this->actingAs($this->connectedUser())->postJson('/spotify-library', ['action' => 'import', 'kind' => 'liked', 'offset' => 0])->assertOk()
            ->assertExactJson(['success' => false, 'error' => self::ENDED, 'ended' => true]);

        $this->actingAs($this->connectedUser())->getJson('/spotify?action=status')->assertOk()
            ->assertExactJson(['configured' => true, 'connected' => false, 'note' => SpotifyApi::ENDED.' Connect again to use Spotify here.']);
    }

    public function test_the_players_token_answer_says_when_the_connection_ended(): void
    {
        Http::fake(['accounts.spotify.com/*' => self::revoked()]);
        $user = $this->connectedUser(expired: true);

        $this->actingAs($user)->getJson('/spotify?action=token')->assertStatus(401)
            ->assertExactJson(['error' => 'Not authenticated', 'ended' => true]);
        // Once: after that, no connection
        $this->actingAs($user->fresh())->getJson('/spotify?action=token')->assertStatus(401)
            ->assertExactJson(['error' => 'Not authenticated']);
    }

    public function test_a_pasted_link_says_the_connection_ended_rather_than_reading_with_the_apps_token(): void
    {
        $grants = [];
        Http::fake([
            'accounts.spotify.com/*' => function (Request $request) use (&$grants) {
                $grants[] = $request['grant_type'];

                return $request['grant_type'] === 'refresh_token'
                    ? self::revoked()
                    : Http::response(['access_token' => 'app-token', 'expires_in' => 3600]);
            },
            'api.spotify.com/v1/playlists/PL1?*' => Http::response(['name' => 'Mix', 'images' => [], 'owner' => ['id' => 'me']]),
            'api.spotify.com/v1/playlists/PL1/items*' => Http::response(['items' => [$this->entry('t1')], 'total' => 1, 'next' => null]),
        ]);
        $user = $this->connectedUser(expired: true);
        $paste = fn () => $this->actingAs($user->fresh())->postJson('/spotify', ['action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1'])->assertOk();

        $paste()->assertExactJson(['success' => false, 'error' => self::ENDED]);
        $this->assertSame(['refresh_token'], $grants);
        // Said once: then it reads as an account never connected, with the
        // app's own token
        $paste()->assertJson(['success' => true, 'total' => 1]);
        $this->assertSame(['refresh_token', 'client_credentials'], $grants);
    }
}

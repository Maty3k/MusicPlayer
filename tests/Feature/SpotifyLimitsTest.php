<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\SpotifyApi;
use App\Support\SpotifyRateLimited;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

/**
 * Spotify's 429s: its limit for this app used up ("reason":
 * "QUOTA_EXCEEDED", shared by everyone using the app, with a Retry-After that
 * can run to hours), or a moment's "fewer requests, please". Either way the
 * endpoint that answered isn't asked again until the Retry-After has passed,
 * by anyone, and every read says what happened and when to try again,
 * rather than "not connected", "no playlists" or a list cut short without a
 * word.
 */
class SpotifyLimitsTest extends TestCase
{
    use RefreshDatabase;

    private const QUOTA = 'Spotify’s limit for this app is used up for now.';

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.spotify.client_id' => 'client-id',
            'services.spotify.client_secret' => 'client-secret',
            'services.spotify.redirect_uri' => 'http://localhost/spotify?action=callback',
        ]);
        Http::preventStrayRequests();
    }

    /** A token good for two days, so moving the clock by hours needs no refresh. */
    private function connectedUser(?string $spotifyUserId = null): User
    {
        $user = User::forceCreate([
            'name' => 'Listener',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
            'spotify_user_id' => $spotifyUserId,
        ]);
        $user->spotifyToken()->create([
            'access_token' => 'user-token',
            'refresh_token' => 'refresh-token',
            'expires_at' => now()->addDays(2),
        ]);

        return $user;
    }

    /** Spotify's answer when the app's quota is used up (developer.spotify.com, Rate limits). */
    private static function quota(int $retryAfter)
    {
        return Http::response(['error' => ['status' => 429, 'message' => 'Too many requests', 'reason' => 'QUOTA_EXCEEDED']], 429, ['Retry-After' => (string) $retryAfter]);
    }

    /** Its answer when it only asks for fewer requests: no reason. */
    private static function busy(?int $retryAfter)
    {
        return Http::response(['error' => ['status' => 429, 'message' => 'Too many requests']], 429, $retryAfter === null ? [] : ['Retry-After' => (string) $retryAfter]);
    }

    private static function offset(Request $request): int
    {
        parse_str((string) parse_url($request->url(), PHP_URL_QUERY), $query);

        return (int) ($query['offset'] ?? 0);
    }

    private function entry(string $id): array
    {
        return ['is_local' => false, 'item' => ['id' => $id, 'type' => 'track', 'name' => "Song $id", 'duration_ms' => 1000,
            'artists' => [['name' => 'Artist']], 'album' => ['name' => 'Album', 'images' => []]]];
    }

    public function test_a_used_up_quota_stops_reading_that_endpoint_until_its_retry_after_and_says_when(): void
    {
        $asked = 0;
        Http::fake([
            'api.spotify.com/v1/playlists/*/items*' => function () use (&$asked) {
                $asked++;

                return self::quota(7200);
            },
            'api.spotify.com/v1/me/playlists*' => Http::response(['items' => [['id' => 'PL1', 'name' => 'Mix', 'owner' => ['id' => 'me'], 'items' => ['total' => 3]]], 'next' => null]),
        ]);
        $user = $this->connectedUser();
        $row = fn (string $id) => $this->actingAs($user)->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => $id])->assertOk();

        $row('PL1')->assertJson(['success' => false, 'error' => self::QUOTA.' Try again in about 2 hours.']);
        // Another playlist's songs come from the same endpoint: not asked for
        $row('PL2')->assertJson(['success' => false, 'error' => self::QUOTA.' Try again in about 2 hours.']);
        $this->assertSame(1, $asked);
        // Spotify counts its quota by groups of endpoints: the others are
        // still read
        $this->actingAs($user)->getJson('/spotify?action=playlists')->assertOk()->assertJson(['success' => true]);

        // The wait said is what is left of it
        $this->travel(80)->minutes();
        $row('PL2')->assertJson(['success' => false, 'error' => self::QUOTA.' Try again in about 40 minutes.']);
        $this->assertSame(1, $asked);

        $this->travel(41)->minutes();
        $row('PL2');
        $this->assertSame(2, $asked);
    }

    public function test_spotify_asking_for_fewer_requests_holds_that_endpoints_reads_for_its_retry_after(): void
    {
        $answers = [self::busy(5), Http::response(['items' => [$this->entry('t1')], 'total' => 1, 'next' => null])];
        $asked = 0;
        Http::fake(['api.spotify.com/v1/playlists/*/items*' => function () use (&$answers, &$asked) {
            $asked++;

            return array_shift($answers);
        }]);
        $user = $this->connectedUser();
        $row = fn (string $id) => $this->actingAs($user)->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => $id])->assertOk();

        $row('PL1')->assertJson(['success' => false, 'error' => 'Spotify is busy right now. Try again in 5 seconds.', 'retry_after' => 5]);
        $row('PL1')->assertJson(['success' => false, 'retry_after' => 5]);
        $this->assertSame(1, $asked);

        $this->travel(6)->seconds();
        $row('PL1')->assertJson(['success' => true]);
        $this->assertSame(2, $asked);
    }

    public function test_a_429_without_a_wait_holds_reads_half_a_minute_and_a_huge_wait_a_day_at_most(): void
    {
        $answer = null;
        $asked = 0;
        Http::fake(['api.spotify.com/v1/playlists/*/items*' => function () use (&$answer, &$asked) {
            $asked++;

            return $answer();
        }]);
        $user = $this->connectedUser();
        $row = fn () => $this->actingAs($user)->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => 'PL1'])->assertOk();

        $answer = fn () => self::busy(null);
        $row()->assertJson(['error' => 'Spotify is busy right now. Try again in 30 seconds.', 'retry_after' => 30]);
        $this->travel(31)->seconds();

        $answer = fn () => self::quota(10_000_000);
        $row()->assertJson(['error' => self::QUOTA.' Try again in about 24 hours.']);
        $this->travel(1)->days();
        $this->travel(1)->seconds();
        $row();
        $this->assertSame(3, $asked);
    }

    public function test_a_used_up_quota_is_logged_with_the_endpoint(): void
    {
        Log::spy();
        Http::fake(['api.spotify.com/v1/playlists/*/items*' => self::quota(600)]);
        $user = $this->connectedUser();

        foreach (['PL1', 'PL2'] as $id) {
            $this->actingAs($user)->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => $id])->assertOk();
        }

        // Once: the second read never reached Spotify
        Log::shouldHaveReceived('warning')->once()
            ->with('Spotify says this app\'s quota is used up', ['endpoint' => '/playlists/{id}/items', 'retry_after' => 600]);
    }

    public function test_settings_says_spotify_is_limited_rather_than_not_connected(): void
    {
        Http::fake(['api.spotify.com/v1/me' => self::quota(3000)]);

        $this->actingAs($this->connectedUser('spotify-matei'))->getJson('/spotify?action=status')->assertOk()
            ->assertExactJson([
                'configured' => true,
                'connected' => true,
                'linked' => true,
                'user' => ['name' => '', 'image' => '', 'premium' => false],
                'note' => self::QUOTA.' Try again in about 50 minutes.',
            ]);
    }

    public function test_your_playlists_says_spotifys_limit_and_when_to_try_again(): void
    {
        Http::fake(['api.spotify.com/v1/me/playlists*' => self::quota(900)]);

        $this->actingAs($this->connectedUser())->getJson('/spotify?action=playlists')->assertOk()
            ->assertExactJson(['success' => false, 'error' => self::QUOTA.' Try again in about 15 minutes.', 'refused' => false, 'limited' => true]);
    }

    public function test_your_playlists_keeps_what_it_read_before_a_page_failed_and_says_some_are_missing(): void
    {
        $later = null;
        Http::fake(['api.spotify.com/v1/me/playlists*' => function (Request $request) use (&$later) {
            return self::offset($request) === 0
                ? Http::response(['items' => [['id' => 'PL1', 'name' => 'Mix', 'owner' => ['id' => 'me'], 'items' => ['total' => 3]]], 'next' => 'https://api.spotify.com/v1/me/playlists?offset=50&limit=50'])
                : $later();
        }]);
        $mix = [['id' => 'PL1', 'name' => 'Mix', 'image' => '', 'tracks' => 3, 'owner' => '']];

        $later = fn () => self::quota(900);
        $this->actingAs($this->connectedUser())->getJson('/spotify?action=playlists')->assertOk()
            ->assertExactJson(['success' => true, 'playlists' => $mix,
                'note' => 'Some of your playlists couldn’t be read. '.self::QUOTA.' Try again in about 15 minutes.']);

        // (Once the wait for that is over)
        $this->travel(901)->seconds();
        $later = fn () => Http::response('upstream connect error', 502);
        $this->actingAs($this->connectedUser())->getJson('/spotify?action=playlists')->assertOk()
            ->assertExactJson(['success' => true, 'playlists' => $mix,
                'note' => 'Some of your playlists couldn’t be read. Try again in a moment.']);
    }

    public function test_a_playlist_read_cut_short_by_a_limit_says_how_far_it_got_and_when_to_try_again(): void
    {
        Http::fake([
            'api.spotify.com/v1/playlists/PL1?*' => Http::response(['name' => 'Mix', 'images' => [], 'owner' => ['id' => 'me']]),
            'api.spotify.com/v1/playlists/PL1/items*' => function (Request $request) {
                return self::offset($request) === 0
                    ? Http::response(['items' => [$this->entry('t1'), $this->entry('t2')], 'total' => 150, 'next' => 'https://api.spotify.com/v1/playlists/PL1/items?offset=100'])
                    : self::quota(4000);
            },
        ]);
        $user = $this->connectedUser();
        $limit = self::QUOTA.' Try again in about 67 minutes.';

        // A pasted link, and a row of "Your playlists"
        $this->actingAs($user)->postJson('/spotify', ['action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1'])->assertOk()
            ->assertJson(['success' => true, 'total' => 2, 'playlistTotal' => 150, 'incomplete' => true, 'limit' => $limit]);
        $this->travel(4001)->seconds();
        $this->actingAs($user)->postJson('/spotify', ['action' => 'playlist_tracks', 'playlist_id' => 'PL1'])->assertOk()
            ->assertJson(['success' => true, 'playlistTotal' => 150, 'incomplete' => true, 'limit' => $limit])
            ->assertJsonCount(2, 'songs');
    }

    public function test_a_pasted_link_says_spotifys_limit(): void
    {
        Http::fake(['api.spotify.com/v1/playlists/PL1?*' => self::quota(200)]);

        $this->actingAs($this->connectedUser())->postJson('/spotify', ['action' => 'import_url', 'url' => 'https://open.spotify.com/playlist/PL1'])->assertOk()
            ->assertExactJson(['success' => false, 'error' => self::QUOTA.' Try again in about 4 minutes.', 'retry_after' => 200]);
    }

    public function test_continue_with_spotify_says_when_to_try_again_when_spotify_limits_reading_the_account(): void
    {
        $asked = 0;
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'user-token', 'refresh_token' => 'refresh-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/me' => function () use (&$asked) {
                $asked++;

                return self::quota(3600);
            },
        ]);
        $callback = fn () => $this->withSession(['spotify_state' => 'state-123', 'spotify_flow' => 'login'])
            ->get('/spotify?action=callback&code=auth-code&state=state-123');

        $callback()->assertRedirect(route('login'))
            ->assertSessionHasErrors(['spotify' => 'Spotify sign-in did not complete. '.self::QUOTA.' Try again in about 60 minutes.']);
        // Again, before the wait is over: Spotify isn't asked
        $callback()->assertRedirect(route('login'))->assertSessionHasErrors('spotify');

        $this->assertSame(1, $asked);
        $this->assertGuest();
        $this->assertSame(0, User::count());
    }

    public function test_connecting_says_when_to_try_again_and_keeps_the_old_connection(): void
    {
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'new-token', 'refresh_token' => 'new-refresh', 'expires_in' => 3600]),
            'api.spotify.com/v1/me' => self::busy(12),
        ]);
        $user = $this->connectedUser('spotify-matei');

        $this->actingAs($user)->withSession(['spotify_state' => 'state-123', 'spotify_flow' => 'connect'])
            ->get('/spotify?action=callback&code=auth-code&state=state-123')
            ->assertRedirect('/')
            ->assertSessionHas('status', 'Spotify didn’t connect. Spotify is busy right now. Try again in 12 seconds.');

        $this->assertSame('user-token', $user->spotifyToken()->firstOrFail()->access_token);
    }

    public function test_the_library_import_waits_out_only_a_short_429_and_stops_at_a_long_one_or_the_quota(): void
    {
        $answer = null;
        Http::fake([
            'api.spotify.com/v1/playlists/pl1?*' => Http::response(['name' => 'Road Trip']),
            'api.spotify.com/v1/playlists/pl1/items*' => function () use (&$answer) {
                return $answer();
            },
        ]);
        $user = $this->connectedUser();
        $chunk = fn () => $this->actingAs($user)->postJson('/spotify-library', ['action' => 'import', 'kind' => 'playlist', 'id' => 'pl1', 'offset' => 0])->assertOk();

        // A short wait: the page sits it out and asks again
        $answer = fn () => self::busy(7);
        $chunk()->assertExactJson(['success' => false, 'error' => 'Spotify is busy right now. Try again in 7 seconds.', 'retry_after' => 7]);
        $this->travel(8)->seconds();

        // A long one, and the quota used up: Spotify asks apps not to retry
        // those on their own, so the page stops the import and says when
        $answer = fn () => self::busy(600);
        $chunk()->assertExactJson(['success' => false, 'error' => 'Spotify is busy right now. Try again in about 10 minutes.', 'limited' => true]);
        $this->travel(601)->seconds();

        $answer = fn () => self::quota(30);
        $chunk()->assertExactJson(['success' => false, 'error' => self::QUOTA.' Try again in 30 seconds.', 'limited' => true]);

        $this->assertFalse($user->playlists()->where('slug', 'spotify-pl1')->exists());
    }

    public function test_planning_the_library_import_says_spotifys_limit(): void
    {
        Http::fake(['api.spotify.com/v1/me/tracks*' => self::quota(7200)]);

        $this->actingAs($this->connectedUser())->postJson('/spotify-library', ['action' => 'plan'])->assertOk()
            ->assertExactJson(['success' => false, 'error' => self::QUOTA.' Try again in about 2 hours.', 'limited' => true]);
    }

    public function test_endpoints_are_told_apart_without_their_ids(): void
    {
        $this->assertSame('/playlists/{id}/items', SpotifyApi::endpoint(SpotifyApi::playlistItemsUrl('37i9dQZF1DXcBWIGoYBM5M')));
        $this->assertSame('/playlists/{id}', SpotifyApi::endpoint(SpotifyApi::API_URL.'/playlists/PL1'));
        $this->assertSame('/users/{id}/playlists', SpotifyApi::endpoint(SpotifyApi::API_URL.'/users/matei.d/playlists'));
        $this->assertSame('/me/tracks', SpotifyApi::endpoint(SpotifyApi::API_URL.'/me/tracks'));
        $this->assertSame('/me/playlists', SpotifyApi::endpoint(SpotifyApi::API_URL.'/me/playlists?offset=50&limit=50'));
        $this->assertSame('/me', SpotifyApi::endpoint(SpotifyApi::API_URL.'/me'));
    }

    public function test_waits_are_said_in_seconds_minutes_or_hours(): void
    {
        $said = [1 => '1 second', 59 => '59 seconds', 119 => '119 seconds', 120 => 'about 2 minutes', 3600 => 'about 60 minutes',
            5399 => 'about 90 minutes', 5400 => 'about 2 hours', 86400 => 'about 24 hours'];
        foreach ($said as $seconds => $words) {
            $this->assertSame($words, SpotifyRateLimited::wait($seconds), "$seconds s");
        }
    }
}

<?php

namespace Tests\Feature;

use App\Models\Song;
use App\Models\User;
use App\Models\YoutubeMatch;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * An account with Spotify linked keeps its Spotify tracks Spotify's: a
 * YouTube match found when one plays is used for that play, not stored on
 * the song (only the page's Web Playback SDK can tell whether the account is
 * Premium, and a stored video would change the song's key). The page says
 * whether Spotify is linked, so it can start the SDK as it loads.
 */
class LinkedSpotifyKeepsItsTracksTest extends TestCase
{
    use RefreshDatabase;

    private const TRACK = '4uLU6hMCjMI75M1A2tKUQC';

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.spotify.client_id' => 'client-id',
            'services.spotify.client_secret' => 'client-secret',
        ]);
    }

    /** $linked: a token for a known Spotify account; $tokenOnly: a token Spotify never said the account of */
    private function user(bool $linked, bool $tokenOnly = false): User
    {
        $user = User::forceCreate([
            'name' => 'Listener',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
            'spotify_user_id' => $linked ? 'spotify-'.uniqid() : null,
        ]);
        if ($linked || $tokenOnly) {
            $user->spotifyToken()->create([
                'access_token' => 'secret-access-token-'.$user->id,
                'refresh_token' => 'secret-refresh-token-'.$user->id,
                'expires_at' => now()->addHour(),
            ]);
        }

        return $user;
    }

    private function mix(User $user, string $spotifyId = self::TRACK): Song
    {
        $mix = $user->playlists()->create([
            'slug' => 'mix', 'name' => 'Mix', 'color' => '#d4a574',
            'current_index' => 0, 'source' => 'spotify', 'position' => 0,
        ]);

        return $mix->songs()->create([
            'position' => 0, 'title' => 'Title', 'artist' => 'Artist', 'album' => '', 'cover' => '',
            'spotify_id' => $spotifyId, 'youtube_id' => '', 'mp3_url' => '',
        ]);
    }

    private function cached(): void
    {
        YoutubeMatch::query()->create([
            'spotify_id' => YoutubeMatch::cacheKey(self::TRACK, 'Title', 'Artist'),
            'youtube_id' => 'abcdefghijk',
        ]);
    }

    private function fakeSearchResult(string $videoId): void
    {
        $data = ['v' => ['videoRenderer' => ['videoId' => $videoId]]];
        Http::fake(['www.youtube.com/*' => Http::response('<script>var ytInitialData = '.json_encode($data).';</script>')]);
    }

    private function resolve(User $user, string $spotifyId = self::TRACK): TestResponse
    {
        return $this->actingAs($user)->postJson('/spotify-resolve', [
            'spotify_id' => $spotifyId, 'title' => 'Title', 'artist' => 'Artist',
            'playlist_key' => 'mix', 'song_index' => 0,
        ])->assertOk();
    }

    public function test_a_linked_accounts_spotify_track_gets_its_cached_match_for_this_play_only(): void
    {
        $user = $this->user(linked: true);
        $song = $this->mix($user);
        $this->cached();

        $this->resolve($user)->assertJson(['success' => true, 'youtube_id' => 'abcdefghijk', 'cached' => true, 'saved' => false]);
        $this->assertSame('', (string) $song->fresh()->youtube_id);
    }

    public function test_a_linked_accounts_new_match_is_cached_for_everyone_but_not_stored_on_its_song(): void
    {
        $this->fakeSearchResult('newMatch123');
        $user = $this->user(linked: true);
        $song = $this->mix($user);

        $this->resolve($user)->assertJson(['success' => true, 'youtube_id' => 'newMatch123', 'cached' => false, 'saved' => false]);
        $this->assertSame('', (string) $song->fresh()->youtube_id);
        $this->assertSame('newMatch123', YoutubeMatch::query()
            ->where('spotify_id', YoutubeMatch::cacheKey(self::TRACK, 'Title', 'Artist'))->value('youtube_id'));
    }

    public function test_an_account_without_spotify_linked_still_keeps_the_match(): void
    {
        $user = $this->user(linked: false);
        $song = $this->mix($user);
        $this->cached();

        $this->resolve($user)->assertJson(['success' => true, 'youtube_id' => 'abcdefghijk', 'saved' => true]);
        $this->assertSame('abcdefghijk', $song->fresh()->youtube_id);
    }

    public function test_after_disconnect_the_match_is_kept_again(): void
    {
        $user = $this->user(linked: true);
        $song = $this->mix($user);
        $this->cached();

        $this->actingAs($user)->postJson('/spotify', ['action' => 'logout'])->assertOk();

        $this->resolve($user)->assertJson(['saved' => true]);
        $this->assertSame('abcdefghijk', $song->fresh()->youtube_id);
    }

    public function test_a_token_left_from_when_the_server_had_spotify_does_not_count(): void
    {
        $user = $this->user(linked: true);
        $song = $this->mix($user);
        $this->cached();
        config(['services.spotify.client_id' => null]);

        $this->resolve($user)->assertJson(['saved' => true]);
        $this->assertSame('abcdefghijk', $song->fresh()->youtube_id);
    }

    public function test_a_linked_accounts_title_only_song_still_keeps_its_match(): void
    {
        $this->fakeSearchResult('titleOnly11');
        $user = $this->user(linked: true);
        $song = $this->mix($user, spotifyId: '');

        $this->resolve($user, spotifyId: '')->assertJson(['success' => true, 'youtube_id' => 'titleOnly11', 'saved' => true]);
        $this->assertSame('titleOnly11', $song->fresh()->youtube_id);
    }

    public function test_the_page_says_whether_spotify_is_linked_and_never_carries_the_token(): void
    {
        Http::fake();
        $linked = $this->user(linked: true);
        $other = $this->user(linked: false);

        $this->actingAs($linked)->get('/')->assertOk()
            ->assertSee('const spotifyLinked = true;', false)
            ->assertDontSee('secret-access-token-', false)
            ->assertDontSee('secret-refresh-token-', false);
        $this->actingAs($other)->get('/')->assertOk()
            ->assertSee('const spotifyLinked = false;', false);
        Http::assertNothingSent();
    }

    public function test_a_users_spotify_tokens_never_go_with_it_into_an_array_or_json(): void
    {
        // The page loads the token onto the signed-in user (hasLinkedSpotify):
        // a copy of the user turned into an array or JSON mustn't carry it
        $user = $this->user(linked: true);
        $this->assertTrue($user->hasLinkedSpotify());
        $this->assertTrue($user->relationLoaded('spotifyToken'));

        $token = $user->toArray()['spotify_token'];
        $this->assertArrayNotHasKey('access_token', $token);
        $this->assertArrayNotHasKey('refresh_token', $token);
        $this->assertStringNotContainsString('secret-access-token', $user->toJson());
        $this->assertStringNotContainsString('secret-refresh-token', $user->toJson());
    }

    public function test_without_spotify_on_the_server_no_page_says_linked_or_looks_for_a_link(): void
    {
        $user = $this->user(linked: true);
        config(['services.spotify.client_id' => null]);
        $asked = 0;
        DB::listen(function ($query) use (&$asked) {
            if (str_contains($query->sql, 'spotify_tokens')) {
                $asked++;
            }
        });

        $this->actingAs($user)->get('/')->assertOk()
            ->assertSee('const spotifyOn = false;', false)
            ->assertSee('const spotifyLinked = false;', false);
        $this->assertSame(0, $asked);
    }

    public function test_status_says_a_link_is_one(): void
    {
        $user = $this->user(linked: true);
        Http::fake(['api.spotify.com/v1/me' => Http::response(['id' => $user->spotify_user_id, 'display_name' => 'Listener'])]);

        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertJson(['configured' => true, 'connected' => true, 'linked' => true]);
        $this->actingAs($user)->get('/')->assertOk()->assertSee('const spotifyLinkUnknown = false;', false);
    }

    public function test_a_link_from_before_the_server_kept_the_spotify_account_learns_it_from_status(): void
    {
        // Connected before users.spotify_user_id existed: a token, no account
        $user = $this->user(linked: false, tokenOnly: true);
        Http::fake(['api.spotify.com/v1/me' => Http::response(['id' => 'legacy-listener', 'display_name' => 'Listener'])]);

        // The page asks Spotify's status as it loads...
        $this->actingAs($user)->get('/')->assertOk()
            ->assertSee('const spotifyLinked = false;', false)
            ->assertSee('const spotifyLinkUnknown = true;', false);
        // ...which learns whose Spotify account it is, so it is a link now
        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertJson(['configured' => true, 'connected' => true, 'linked' => true]);

        $this->assertTrue($user->fresh()->hasLinkedSpotify());
        $this->actingAs($user->fresh())->get('/')->assertOk()
            ->assertSee('const spotifyLinked = true;', false)
            ->assertSee('const spotifyLinkUnknown = false;', false);
        // ...for playing only: "Continue with Spotify" signs in by
        // spotify_user_id, which only connecting or signing in sets
        $this->assertNull($user->fresh()->spotify_user_id);
        // ...for a month, then its page asks again
        $this->travel(29)->days();
        $this->assertTrue($user->fresh()->hasLinkedSpotify());
        $this->assertFalse($user->fresh()->shouldAskSpotifyStatus());
        $this->travel(2)->days();
        $this->assertFalse($user->fresh()->hasLinkedSpotify());
        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
        $this->assertTrue($user->fresh()->shouldAskSpotifyStatus());
    }

    public function test_a_learned_link_never_signs_anyone_in(): void
    {
        // Connected before "Continue with Spotify" existed, perhaps on a
        // browser signed in to someone else's Spotify: learning the account
        // mustn't let that Spotify account sign in here
        $user = $this->user(linked: false, tokenOnly: true);
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'new-token', 'refresh_token' => 'new-refresh', 'expires_in' => 3600]),
            'api.spotify.com/v1/me' => Http::response(['id' => 'legacy-listener', 'display_name' => 'Listener']),
        ]);
        $this->actingAs($user)->getJson('/spotify?action=status')->assertJson(['linked' => true]);
        $this->post('/logout');
        $this->assertGuest();

        $this->withSession(['spotify_state' => 'state-123', 'spotify_flow' => 'login'])
            ->get('/spotify?action=callback&code=auth-code&state=state-123')
            ->assertRedirect('/?spotify=signed-in');

        // A new account for that Spotify account, not the one that connected it
        $this->assertAuthenticated();
        $this->assertNotSame($user->id, auth()->id());
        $this->assertSame(2, User::count());
        $this->assertNull($user->fresh()->spotify_user_id);
    }

    public function test_disconnect_forgets_a_learned_link(): void
    {
        $user = $this->user(linked: false, tokenOnly: true);
        $song = $this->mix($user);
        $this->cached();
        Http::fake(['api.spotify.com/v1/me' => Http::response(['id' => 'legacy-listener', 'display_name' => 'Listener'])]);
        $this->actingAs($user)->getJson('/spotify?action=status')->assertJson(['linked' => true]);

        $this->actingAs($user)->postJson('/spotify', ['action' => 'logout'])->assertOk();

        $this->assertFalse(Cache::has('spotify-link:'.$user->id));
        $this->assertFalse($user->fresh()->hasLinkedSpotify());
        $this->assertFalse($user->fresh()->spotifyLinkUnknown());
        $this->resolve($user->fresh())->assertJson(['saved' => true]);
        $this->assertSame('abcdefghijk', $song->fresh()->youtube_id);
    }

    public function test_two_accounts_connected_to_one_spotify_account_both_play_through_it(): void
    {
        // Two connections from before the server kept the Spotify account
        // (the owner's own Spotify on a second account): neither page takes
        // it from the other, whichever loads first
        $first = $this->user(linked: false, tokenOnly: true);
        $second = $this->user(linked: false, tokenOnly: true);
        Http::fake(['api.spotify.com/v1/me' => Http::response(['id' => 'shared-spotify', 'display_name' => 'Shared'])]);

        $this->actingAs($first)->getJson('/spotify?action=status')->assertJson(['linked' => true]);
        $this->actingAs($second)->getJson('/spotify?action=status')->assertJson(['linked' => true]);

        $this->assertTrue($first->fresh()->hasLinkedSpotify());
        $this->assertTrue($second->fresh()->hasLinkedSpotify());
        $this->assertNull($first->fresh()->spotify_user_id);
        $this->assertNull($second->fresh()->spotify_user_id);
    }

    public function test_a_connection_whose_spotify_account_another_account_signs_in_with_plays_through_it(): void
    {
        $holder = $this->user(linked: true);
        $user = $this->user(linked: false, tokenOnly: true);
        Http::fake(['api.spotify.com/v1/me' => Http::response(['id' => $holder->spotify_user_id, 'display_name' => 'Shared'])]);

        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertJson(['configured' => true, 'connected' => true, 'linked' => true]);

        $this->assertTrue($user->fresh()->hasLinkedSpotify());
        // The holder keeps the sign-in
        $this->assertNull($user->fresh()->spotify_user_id);
        $this->assertSame($holder->spotify_user_id, $holder->fresh()->spotify_user_id);
    }

    public function test_status_a_token_spotify_wont_refresh_stops_the_page_asking_for_a_day(): void
    {
        // Access taken back under the Spotify account's Apps: the refresh is
        // refused, every time
        $user = $this->user(linked: false, tokenOnly: true);
        $user->spotifyToken()->update(['expires_at' => now()->subDay()]);
        $song = $this->mix($user);
        $this->cached();
        Http::fake(['accounts.spotify.com/*' => Http::response(['error' => 'invalid_grant', 'error_description' => 'Refresh token revoked'], 400)]);

        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertExactJson(['configured' => true, 'connected' => false]);

        // Its page stops asking...
        $this->actingAs($user->fresh())->get('/')->assertOk()->assertSee('const spotifyLinkUnknown = false;', false);
        $this->assertFalse($user->fresh()->shouldAskSpotifyStatus());
        // ...but the link is still unknown, so its tracks keep their keys
        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
        $this->resolve($user->fresh())->assertJson(['saved' => false]);
        $this->assertSame('sp:'.self::TRACK, $song->fresh()->frontendKey());
        // ...and it asks again the next day
        $this->travel(23)->hours();
        $this->assertFalse($user->fresh()->shouldAskSpotifyStatus());
        $this->travel(2)->hours();
        $this->assertTrue($user->fresh()->shouldAskSpotifyStatus());
    }

    public function test_status_spotify_failing_to_refresh_the_token_just_then_asks_again_at_the_next_page(): void
    {
        // Spotify's token service answering 503 once, or not in time: the next
        // refresh may well work, so nothing waits a day
        $failures = [
            '503' => fn () => Http::response('upstream connect error', 503),
            'timeout' => fn () => throw new ConnectionException('cURL error 28: Operation timed out'),
            'invalid_client' => fn () => Http::response(['error' => 'invalid_client'], 400),
            // The app's keys refused as RFC 6749 asks for Basic auth: no
            // connecting again would help
            'invalid_client 401' => fn () => Http::response(['error' => 'invalid_client', 'error_description' => 'Invalid client secret'], 401, ['WWW-Authenticate' => 'Basic realm="spotify"']),
            // A proxy or a captive portal answering for it
            'no access_token' => fn () => Http::response(['token_type' => 'Bearer'], 200),
            '403 page' => fn () => Http::response('<html><body>Access denied</body></html>', 403),
            'unauthorized_client' => fn () => Http::response(['error' => 'unauthorized_client', 'error_description' => 'Unauthorized client'], 400),
            'error object' => fn () => Http::response(['error' => ['status' => 400, 'message' => 'Bad request']], 400),
        ];
        $this->cached();
        // One fake that answers with $fail: a second Http::fake would only be
        // asked after the first, which answers every request
        $fail = null;
        $current = '';
        $sent = [];
        Http::fake(function ($request) use (&$fail, &$current, &$sent) {
            if (! str_contains($request->url(), 'accounts.spotify.com')) {
                return Http::response('', 404);
            }
            $sent[] = $current;

            return $fail();
        });
        foreach ($failures as $label => $answer) {
            $fail = $answer;
            $current = $label;
            $user = $this->user(linked: false, tokenOnly: true);
            $user->spotifyToken()->update(['expires_at' => now()->subMinutes(5)]);
            $song = $this->mix($user);

            $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
                ->assertExactJson(['configured' => true, 'connected' => false]);

            $this->assertTrue($user->fresh()->spotifyLinkUnknown(), $label);
            $this->assertTrue($user->fresh()->shouldAskSpotifyStatus(), $label);
            $this->actingAs($user->fresh())->get('/')->assertOk()->assertSee('const spotifyLinkUnknown = true;', false);
            // Its tracks keep their keys meanwhile
            $this->resolve($user->fresh())->assertJson(['saved' => false]);
            $this->assertSame('sp:'.self::TRACK, $song->fresh()->frontendKey(), $label);
        }
        $this->assertSame(array_keys($failures), array_values(array_unique($sent)));
    }

    public function test_status_a_token_kept_without_a_refresh_token_stops_the_page_asking_for_a_day(): void
    {
        // Nothing to refresh it with: only connecting again helps, as when
        // Spotify won't refresh it, and Spotify isn't asked
        $user = $this->user(linked: false, tokenOnly: true);
        // Through the model, as the callback stores it: the column is encrypted
        $user->spotifyToken->update(['expires_at' => now()->subDay(), 'refresh_token' => '']);
        Http::fake();

        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertExactJson(['configured' => true, 'connected' => false]);

        Http::assertNothingSent();
        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
        $this->assertFalse($user->fresh()->shouldAskSpotifyStatus());
        $this->travel(23)->hours();
        $this->assertFalse($user->fresh()->shouldAskSpotifyStatus());
        $this->travel(2)->hours();
        $this->assertTrue($user->fresh()->shouldAskSpotifyStatus());
    }

    public function test_status_spotify_too_busy_to_refresh_the_token_stops_the_page_asking_for_an_hour(): void
    {
        $user = $this->user(linked: false, tokenOnly: true);
        $user->spotifyToken()->update(['expires_at' => now()->subMinutes(5)]);
        Http::fake(['accounts.spotify.com/*' => Http::response('', 429, ['Retry-After' => '30'])]);

        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertExactJson(['configured' => true, 'connected' => false]);

        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
        $this->travel(59)->minutes();
        $this->assertFalse($user->fresh()->shouldAskSpotifyStatus());
        $this->travel(2)->minutes();
        $this->assertTrue($user->fresh()->shouldAskSpotifyStatus());
    }

    public function test_status_spotify_refusing_the_token_or_asking_for_fewer_requests_stops_the_page_asking_for_an_hour(): void
    {
        // One fake that answers with $status: a second Http::fake would only
        // be asked after the first, which answers every request
        $status = 0;
        $sent = [];
        Http::fake(['api.spotify.com/v1/me' => function () use (&$status, &$sent) {
            $sent[] = $status;

            return Http::response(['error' => ['status' => $status, 'message' => 'No']], $status, $status === 429 ? ['Retry-After' => '20'] : []);
        }]);
        // Refused: not connected. Fewer requests asked for: connected, as the
        // token says, with why its account can't be shown, and when to try
        // again (not "Connect Spotify", which can't help)
        $answers = [
            401 => ['configured' => true, 'connected' => false],
            429 => ['configured' => true, 'connected' => true, 'linked' => false,
                'user' => ['name' => '', 'image' => '', 'premium' => false],
                'note' => 'Spotify is busy right now. Try again in 20 seconds.'],
        ];
        foreach ($answers as $status => $answer) {
            $user = $this->user(linked: false, tokenOnly: true);

            $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
                ->assertExactJson($answer);

            $this->assertTrue($user->fresh()->spotifyLinkUnknown(), "status $status");
            $this->assertFalse($user->fresh()->shouldAskSpotifyStatus(), "status $status");
            $this->travel(59)->minutes();
            $this->assertFalse($user->fresh()->shouldAskSpotifyStatus(), "status $status");
            $this->travel(2)->minutes();
            $this->assertTrue($user->fresh()->shouldAskSpotifyStatus(), "status $status");
        }
        $this->assertSame([401, 429], $sent);
    }

    public function test_status_notes_no_wait_for_a_known_link_so_its_page_asks_as_soon_as_the_link_lapses(): void
    {
        // A link learned half an hour before its month is up
        // (rememberSpotifyAccount), whose token Spotify won't refresh, or
        // turns down: the waits before asking again are only for a link not
        // known, so as soon as this one lapses its page asks again
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['error' => 'invalid_grant', 'error_description' => 'Refresh token revoked'], 400),
            'api.spotify.com/v1/me' => Http::response(['error' => ['status' => 401, 'message' => 'No']], 401),
        ]);
        foreach (['refresh refused' => -5, 'token refused' => 60] as $label => $minutesLeft) {
            $user = $this->user(linked: false, tokenOnly: true);
            $user->rememberSpotifyAccount('legacy-listener');
            $this->travel(30 * 24 * 60 - 30)->minutes();
            $user->spotifyToken()->update(['expires_at' => now()->addMinutes($minutesLeft)]);

            $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
                ->assertExactJson(['configured' => true, 'connected' => false]);
            $this->assertTrue($user->fresh()->hasLinkedSpotify(), $label);

            $this->travel(45)->minutes();
            $this->assertTrue($user->fresh()->spotifyLinkUnknown(), $label);
            $this->assertTrue($user->fresh()->shouldAskSpotifyStatus(), $label);
            $this->actingAs($user->fresh())->get('/')->assertOk()->assertSee('const spotifyLinkUnknown = true;', false);
        }
    }

    public function test_status_keeps_the_token_when_spotify_refuses_it(): void
    {
        $user = $this->user(linked: false, tokenOnly: true);
        Http::fake(['api.spotify.com/v1/me' => Http::response('Check settings on https://developer.spotify.com/dashboard, the user may not be registered.', 403)]);

        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertExactJson(['configured' => true, 'connected' => false]);

        $this->assertNotNull($user->spotifyToken()->first());
        $this->assertNull($user->fresh()->spotify_user_id);
        // Not a link: its page stops asking for a day
        $this->assertFalse($user->fresh()->spotifyLinkUnknown());
        $this->travel(23)->hours();
        $this->assertFalse($user->fresh()->spotifyLinkUnknown());
        $this->travel(2)->hours();
        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
    }

    public function test_status_spotify_cant_answer_just_now_leaves_the_link_unknown(): void
    {
        $user = $this->user(linked: false, tokenOnly: true);
        Http::fake(['api.spotify.com/v1/me' => Http::response('Spotify is having a moment', 503)]);

        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertExactJson(['configured' => true, 'connected' => false]);

        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
        $this->assertTrue($user->fresh()->shouldAskSpotifyStatus());
        $this->actingAs($user)->get('/')->assertOk()->assertSee('const spotifyLinkUnknown = true;', false);
    }

    public function test_a_link_not_learned_yet_keeps_its_tracks_key_while_status_is_on_its_way(): void
    {
        // The page resolves its restored song as it asks for status: the
        // match mustn't be stored before status learns the account
        $user = $this->user(linked: false, tokenOnly: true);
        $song = $this->mix($user);
        $this->cached();
        Http::fake(['api.spotify.com/v1/me' => Http::response(['id' => 'legacy-listener', 'display_name' => 'Listener'])]);

        $this->resolve($user)->assertJson(['success' => true, 'youtube_id' => 'abcdefghijk', 'saved' => false]);
        $this->actingAs($user)->getJson('/spotify?action=status')->assertJson(['linked' => true]);
        $this->resolve($user->fresh())->assertJson(['success' => true, 'youtube_id' => 'abcdefghijk', 'saved' => false]);

        $this->assertSame('sp:'.self::TRACK, $song->fresh()->frontendKey());
    }

    public function test_a_token_without_a_known_spotify_account_is_not_a_link(): void
    {
        // Linked before the callback turned such accounts away: Spotify gave a
        // token, then wouldn't say whose (its Personal tier refuses accounts
        // the app's owner hasn't added)
        $user = $this->user(linked: false, tokenOnly: true);
        $song = $this->mix($user);
        $this->cached();
        Http::fake(['api.spotify.com/v1/me' => Http::response('Check settings on https://developer.spotify.com/dashboard, the user may not be registered.', 403)]);

        $this->assertFalse($user->hasLinkedSpotify());
        $this->actingAs($user)->get('/')->assertOk()
            ->assertSee('const spotifyLinked = false;', false)
            ->assertSee('const spotifyLinkUnknown = true;', false);
        // Until Spotify has said, its tracks keep their keys...
        $this->resolve($user)->assertJson(['success' => true, 'youtube_id' => 'abcdefghijk', 'saved' => false]);
        $this->assertSame('', (string) $song->fresh()->youtube_id);
        // ...and once Spotify turns it away, it is an account without Spotify linked
        $this->actingAs($user)->getJson('/spotify?action=status')->assertJson(['connected' => false]);
        $this->actingAs($user->fresh())->get('/')->assertOk()->assertSee('const spotifyLinkUnknown = false;', false);
        $this->resolve($user->fresh())->assertJson(['success' => true, 'youtube_id' => 'abcdefghijk', 'saved' => true]);
        $this->assertSame('abcdefghijk', $song->fresh()->youtube_id);
    }
}

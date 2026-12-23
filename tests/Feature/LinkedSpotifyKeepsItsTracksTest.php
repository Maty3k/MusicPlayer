<?php

namespace Tests\Feature;

use App\Models\Song;
use App\Models\User;
use App\Models\YoutubeMatch;
use Illuminate\Foundation\Testing\RefreshDatabase;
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

        $this->assertSame('legacy-listener', $user->fresh()->spotify_user_id);
        $this->assertTrue($user->fresh()->hasLinkedSpotify());
        $this->actingAs($user->fresh())->get('/')->assertOk()
            ->assertSee('const spotifyLinked = true;', false)
            ->assertSee('const spotifyLinkUnknown = false;', false);
    }

    public function test_status_doesnt_link_a_spotify_account_another_account_holds(): void
    {
        $holder = $this->user(linked: true);
        $user = $this->user(linked: false, tokenOnly: true);
        Http::fake(['api.spotify.com/v1/me' => Http::response(['id' => $holder->spotify_user_id, 'display_name' => 'Shared'])]);

        // Connected (it still imports), but not a link: it doesn't stream
        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertJson(['configured' => true, 'connected' => true, 'linked' => false]);

        $this->assertNull($user->fresh()->spotify_user_id);
        $this->assertNotNull($user->spotifyToken()->first());
        // ...and its pages stop asking for a while
        $this->assertTrue(Cache::has('spotify-not-linked:'.$user->id));
        $this->actingAs($user)->get('/')->assertOk()->assertSee('const spotifyLinkUnknown = false;', false);
        // ...for a month
        $this->travel(29)->days();
        $this->assertFalse($user->fresh()->spotifyLinkUnknown());
        $this->travel(2)->days();
        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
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
        $this->travel(25)->hours();
        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
    }

    public function test_status_spotify_cant_answer_just_now_leaves_the_link_unknown(): void
    {
        $user = $this->user(linked: false, tokenOnly: true);
        Http::fake(['api.spotify.com/v1/me' => Http::response('Spotify is having a moment', 503)]);

        $this->actingAs($user)->getJson('/spotify?action=status')->assertOk()
            ->assertExactJson(['configured' => true, 'connected' => false]);

        $this->assertTrue($user->fresh()->spotifyLinkUnknown());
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

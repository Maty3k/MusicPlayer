<?php

namespace Tests\Feature;

use App\Models\Song;
use App\Models\User;
use App\Models\YoutubeMatch;
use Illuminate\Foundation\Testing\RefreshDatabase;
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

    public function test_a_token_without_a_known_spotify_account_is_not_a_link(): void
    {
        // Linked before the callback turned such accounts away: Spotify gave a
        // token, then wouldn't say whose (its Personal tier refuses accounts
        // the app's owner hasn't added)
        $user = $this->user(linked: false, tokenOnly: true);
        $song = $this->mix($user);
        $this->cached();

        $this->assertFalse($user->hasLinkedSpotify());
        $this->actingAs($user)->get('/')->assertOk()->assertSee('const spotifyLinked = false;', false);
        $this->resolve($user)->assertJson(['success' => true, 'youtube_id' => 'abcdefghijk', 'saved' => true]);
        $this->assertSame('abcdefghijk', $song->fresh()->youtube_id);
    }
}

<?php

namespace Tests\Live;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Against the real YouTube, through the app's own routes: the scrapers
 * read YouTube's public pages, which change without notice, and the
 * feature tests only ever see saved copies of them.
 *
 * Not part of the normal run (phpunit.xml lists only Unit and Feature):
 *   php artisan test tests/Live
 * The weekly "youtube" workflow runs it and opens an issue when it fails.
 *
 * When the playlist below disappears (the check then fails on "playlist
 * import"), pick another public one with more than 100 videos, so the
 * paging path is covered too, and put its id in PLAYLIST.
 */
class YoutubeLiveTest extends TestCase
{
    use RefreshDatabase;

    /** "Yacht Rock & Soul | Vevo Playlist" by Vevo Playlists, 232 videos in December 2026 */
    private const PLAYLIST = 'PL9tY0BWXOZFtd7mNMOEmGko-JRdkdWV-s';

    /** A video that has been up since 2009 and is the top result for its own name */
    private const KNOWN_VIDEO = 'dQw4w9WgXcQ';

    private function user(): User
    {
        return User::factory()->create(['email_verified_at' => now()]);
    }

    public function test_search_finds_a_well_known_video_with_its_title_and_channel(): void
    {
        $res = $this->actingAs($this->user())
            ->postJson('/search-youtube', ['query' => 'Rick Astley Never Gonna Give You Up official video'])
            ->assertOk();

        $this->assertTrue($res->json('success'), 'Search failed: '.json_encode($res->json()));
        $results = $res->json('results');
        $this->assertGreaterThanOrEqual(3, count($results), 'Search parsed fewer than 3 results: YouTube\'s results page may have changed shape');
        $this->assertContains(self::KNOWN_VIDEO, array_column($results, 'videoId'), 'The known video is missing from the results: '.json_encode(array_column($results, 'title')));
        foreach ($results as $r) {
            $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{11}$/', $r['videoId']);
            $this->assertNotSame('', $r['title']);
        }
        $this->assertNotSame('', $results[0]['channel'], 'Search no longer reads channel names');
    }

    public function test_spotify_songs_still_resolve_to_a_youtube_video(): void
    {
        $res = $this->actingAs($this->user())
            ->postJson('/spotify-resolve', ['title' => 'Never Gonna Give You Up', 'artist' => 'Rick Astley'])
            ->assertOk();

        $this->assertTrue($res->json('success'), 'Resolving failed: '.json_encode($res->json()));
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{11}$/', (string) $res->json('youtube_id'));
    }

    public function test_playlist_import_reads_a_big_public_playlist_past_its_first_page(): void
    {
        $res = $this->actingAs($this->user())
            ->postJson('/youtube-playlist', ['url' => 'https://www.youtube.com/playlist?list='.self::PLAYLIST])
            ->assertOk();

        $this->assertTrue($res->json('success'), 'Playlist import failed: '.json_encode($res->json()));
        $this->assertNotSame('YouTube playlist', $res->json('name'), 'The playlist\'s own name is no longer read');
        // The page itself carries about 100 videos; more means the
        // continuation requests (YouTube's internal browse API) still work
        $this->assertGreaterThan(100, $res->json('total'), 'Only the first page was read: the continuation requests may be failing');
        foreach (array_slice($res->json('songs'), 0, 20) as $song) {
            $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{11}$/', $song['youtube_id']);
            $this->assertNotSame('', $song['title']);
        }
    }
}

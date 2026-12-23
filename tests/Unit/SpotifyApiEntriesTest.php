<?php

namespace Tests\Unit;

use App\Support\SpotifyApi;
use PHPUnit\Framework\TestCase;

// How the Spotify import reads playlist entries and counts in both shapes
// Spotify's Web API has used (since its February 2026 changes, and before).
class SpotifyApiEntriesTest extends TestCase
{
    private const SONG = ['id' => 't1', 'type' => 'track', 'name' => 'One'];

    public function test_an_entrys_song_is_under_item_or_else_track(): void
    {
        $this->assertSame(self::SONG, SpotifyApi::entryTrack(['is_local' => false, 'item' => self::SONG]));
        $this->assertSame(self::SONG, SpotifyApi::entryTrack(['is_local' => false, 'track' => self::SONG]));
        // Both (Spotify sends both for now): "item" is the current name
        $both = ['item' => ['type' => 'track', 'name' => 'New'], 'track' => ['type' => 'track', 'name' => 'Old']];
        $this->assertSame('New', SpotifyApi::entryTrack($both)['name']);
    }

    public function test_local_files_episodes_and_songs_spotify_no_longer_has_are_not_songs(): void
    {
        // A local file, flagged on the entry, or on the song
        $this->assertNull(SpotifyApi::entryTrack(['is_local' => true, 'item' => self::SONG]));
        $this->assertNull(SpotifyApi::entryTrack(['is_local' => false, 'item' => ['is_local' => true] + self::SONG]));
        $this->assertNull(SpotifyApi::entryTrack(['is_local' => false, 'item' => ['id' => 'e1', 'type' => 'episode', 'name' => 'Ep. 1']]));
        // Spotify: "An item can also be null … Skip those items."
        $this->assertNull(SpotifyApi::entryTrack(['is_local' => false, 'item' => null]));
        $this->assertNull(SpotifyApi::entryTrack(['is_local' => false]));
        $this->assertNull(SpotifyApi::entryTrack(null));
        $this->assertNull(SpotifyApi::entryTrack('t1'));
    }

    public function test_a_playlists_count_is_items_total_or_else_tracks_total(): void
    {
        $this->assertSame(3, SpotifyApi::itemCount(['items' => ['href' => 'x', 'total' => 3]]));
        $this->assertSame(12, SpotifyApi::itemCount(['tracks' => ['href' => 'x', 'total' => 12]]));
        $this->assertSame(0, SpotifyApi::itemCount(['items' => ['total' => 0], 'tracks' => ['total' => 9]]));
        $this->assertSame(9, SpotifyApi::itemCount(['items' => ['href' => 'x'], 'tracks' => ['total' => 9]]));
        $this->assertNull(SpotifyApi::itemCount(['items' => ['total' => 'many']]));
        $this->assertNull(SpotifyApi::itemCount(['name' => 'No count']));
    }

    public function test_a_page_is_unreadable_only_when_no_entry_has_a_song_key(): void
    {
        $this->assertFalse(SpotifyApi::entriesUnreadable([['is_local' => false, 'item' => self::SONG]]));
        $this->assertFalse(SpotifyApi::entriesUnreadable([['is_local' => false, 'track' => self::SONG]]));
        // Songs Spotify no longer has are read (and skipped), not refused
        $this->assertFalse(SpotifyApi::entriesUnreadable([['is_local' => false, 'item' => null], ['is_local' => false, 'item' => null]]));
        $this->assertFalse(SpotifyApi::entriesUnreadable([null, null]));
        $this->assertFalse(SpotifyApi::entriesUnreadable([]));
        // The song under a key this code doesn't know, or not as an object
        $this->assertTrue(SpotifyApi::entriesUnreadable([['is_local' => false, 'song' => self::SONG]]));
        $this->assertTrue(SpotifyApi::entriesUnreadable([null, ['added_at' => '2026-01-01T00:00:00Z']]));
        $this->assertTrue(SpotifyApi::entriesUnreadable(['spotify:track:t1', 'spotify:track:t2']));
        $this->assertTrue(SpotifyApi::entriesUnreadable([['is_local' => false, 'item' => 'spotify:track:t1']]));
    }

    public function test_a_playlist_id_stays_inside_its_path_segment(): void
    {
        $this->assertSame('https://api.spotify.com/v1/playlists/37i9dQZF1DXcBWIGoYBM5M/items', SpotifyApi::playlistItemsUrl('37i9dQZF1DXcBWIGoYBM5M'));
        $this->assertSame('https://api.spotify.com/v1/playlists/..%2Fme%2Ftracks/items', SpotifyApi::playlistItemsUrl('../me/tracks'));
    }
}

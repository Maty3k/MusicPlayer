<?php

namespace App\Http\Controllers\Music;

use App\Models\Playlist;
use App\Models\User;
use App\Support\LibraryLimits;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * The actions of POST /save-music on a playlist as a whole: making, naming,
 * colouring, ordering, sharing and deleting it, its cover, and reading one.
 * MusicController runs them (which one, and in a transaction).
 */
class PlaylistActions extends LibraryActions
{
    /** Create a new, empty user playlist with a generated slug. */
    public function createPlaylist(Request $request, User $user): array
    {
        $name = trim($this->strInput($request, 'name'));
        $color = $this->strInput($request, 'color');

        if ($name === '' || mb_strlen($name) > 30) {
            return ['success' => false, 'error' => 'Invalid playlist name'];
        }
        if (! preg_match('/^#[0-9a-fA-F]{6}$/', $color)) {
            $color = '#d4a574';
        }
        if (LibraryLimits::playlistsLeft($user) < 1) {
            return ['success' => false, 'error' => LibraryLimits::playlistsFullMessage()];
        }

        // A "Favorites" playlist (the welcome wizard's default) is the one the
        // heart button fills, so hearting a song later doesn't spawn a second
        // "Favorites" beside it.
        if (mb_strtolower($name) === 'favorites' && ! $user->playlists()->where('slug', 'favorites')->exists()) {
            $slug = 'favorites';
        } else {
            do {
                $slug = 'pl-'.strtolower(Str::random(10));
            } while ($user->playlists()->where('slug', $slug)->exists());
        }

        $playlist = $user->playlists()->create([
            'slug' => $slug,
            'name' => $name,
            'color' => $color,
            'current_index' => 0,
            'source' => 'user',
            'position' => ((int) ($user->playlists()->max('position') ?? -1)) + 1,
        ]);

        return ['success' => true, 'playlistId' => $slug, 'playlist' => $playlist->toFrontend()];
    }

    /**
     * One playlist, read-only: the phone shows a playlist without making it
     * the playing one, so this touches neither the active playlist, the
     * recents nor any resume point.
     */
    public function getPlaylist(Request $request, User $user): array
    {
        $slug = $this->strInput($request, 'playlist');
        $playlist = $this->findPlaylist($user, $slug);

        if ($playlist === null) {
            return ['success' => false, 'error' => 'Invalid playlist'];
        }

        return [
            'success' => true,
            'playlistId' => $slug,
            'playlist' => $playlist->toFrontend(),
        ];
    }

    public function renamePlaylist(Request $request, User $user): array
    {
        $playlist = $this->findPlaylist($user, $this->strInput($request, 'playlist'));
        $name = trim($this->strInput($request, 'name'));

        // Imported playlists keep names of up to 90 characters (the column
        // holds 100): a longer one is refused, not an error page.
        if ($playlist !== null && $name !== '' && mb_strlen($name) <= 90) {
            $playlist->update(['name' => $name]);

            return ['success' => true];
        }

        return ['success' => false, 'error' => 'Invalid playlist or empty name'];
    }

    public function recolorPlaylist(Request $request, User $user): array
    {
        $playlist = $this->findPlaylist($user, $this->strInput($request, 'playlist'));
        $color = $this->strInput($request, 'color');

        if ($playlist !== null && preg_match('/^#[0-9a-fA-F]{6}$/', $color)) {
            $playlist->update(['color' => $color]);

            return ['success' => true];
        }

        return ['success' => false, 'error' => 'Invalid playlist or color format'];
    }

    /** Pin (or clear) a playlist's cover song. */
    public function setCover(Request $request, User $user): array
    {
        $playlist = $this->findPlaylist($user, $this->strInput($request, 'playlist'));
        $rawIndex = $request->input('songIndex');
        $songIndex = ($rawIndex === null) ? null : filter_var($rawIndex, FILTER_VALIDATE_INT);

        if ($playlist === null) {
            return ['success' => false, 'error' => 'Invalid playlist'];
        }

        if ($songIndex === null || $songIndex === -1) {
            // Reset to auto-pick
            $playlist->update(['cover_song_index' => null]);
        } elseif ($songIndex !== false && $songIndex >= 0
            && ($song = $this->songAt($playlist, $songIndex)) !== null
            && $this->sameSong($song, $request->input('key'))) {
            $playlist->update(['cover_song_index' => $songIndex]);
        } else {
            return ['success' => false, 'error' => 'Invalid song index'];
        }

        return ['success' => true];
    }

    /**
     * Reorder a playlist's songs (drag-to-reorder). `order` is the new sequence
     * of current positions — order[i] is the old position of the song that
     * should end up at index i. Validated as a strict permutation of 0..n-1.
     * `keys`, the page's songs in their order before this change, must match
     * the playlist as it is: a list that changed elsewhere isn't scrambled.
     */
    public function reorderPlaylist(Request $request, User $user): array
    {
        $slug = $this->strInput($request, 'playlist');
        if ($slug === '') {
            $slug = $this->activeSlug($user);
        }
        $playlist = $this->findPlaylist($user, $slug);
        if ($playlist === null) {
            return ['success' => false, 'error' => 'Invalid playlist'];
        }

        $order = $request->input('order');
        $songs = $playlist->songs()->orderBy('position')->get();
        $n = $songs->count();
        if ($n === 0) {
            return ['success' => true];
        }
        if (! is_array($order) || count($order) !== $n) {
            return ['success' => false, 'error' => 'Bad order'];
        }

        $ints = [];
        foreach ($order as $v) {
            $iv = filter_var($v, FILTER_VALIDATE_INT);
            if ($iv === false || $iv < 0 || $iv >= $n) {
                return ['success' => false, 'error' => 'Bad order'];
            }
            $ints[] = $iv;
        }
        $sorted = $ints;
        sort($sorted);
        if ($sorted !== range(0, $n - 1)) {
            return ['success' => false, 'error' => 'Bad order'];
        }
        $keys = $request->input('keys');
        if ($keys !== null) {
            if (! is_array($keys) || count($keys) !== $n) {
                return ['success' => false, 'error' => 'Playlist changed'];
            }
            foreach ($songs->values() as $i => $song) {
                if (! $this->sameSong($song, $keys[$i] ?? null, required: true)) {
                    return ['success' => false, 'error' => 'Playlist changed'];
                }
            }
        }

        foreach ($ints as $newPos => $oldPos) {
            $song = $songs[$oldPos];
            if ((int) $song->position !== $newPos) {
                $song->update(['position' => $newPos]);
            }
        }
        // Follow the currently-selected song AND the pinned cover to new slots
        // (both are positional indexes into the reordered songs).
        $oldCur = (int) $playlist->current_index;
        $newCur = array_search($oldCur, $ints, true);
        if ($newCur !== false && $newCur !== $oldCur) {
            $playlist->update(['current_index' => $newCur]);
        }
        if ($playlist->cover_song_index !== null) {
            $oldCover = (int) $playlist->cover_song_index;
            $newCover = array_search($oldCover, $ints, true);
            if ($newCover !== false && $newCover !== $oldCover) {
                $playlist->update(['cover_song_index' => $newCover]);
            }
        }

        return ['success' => true];
    }

    /** Create (or return the existing) public share link for a playlist. */
    public function sharePlaylist(Request $request, User $user): array
    {
        $playlist = $this->findPlaylist($user, $this->strInput($request, 'playlist'));
        if ($playlist === null) {
            return ['success' => false, 'error' => 'Invalid playlist'];
        }

        if (empty($playlist->share_token)) {
            do {
                $token = Str::random(24);
            } while (Playlist::where('share_token', $token)->exists());
            $playlist->update(['share_token' => $token]);
        }

        return [
            'success' => true,
            'token' => $playlist->share_token,
            'url' => url('/s/'.$playlist->share_token),
        ];
    }

    /** Revoke a playlist's public share link (old links stop working). */
    public function unsharePlaylist(Request $request, User $user): array
    {
        $playlist = $this->findPlaylist($user, $this->strInput($request, 'playlist'));
        if ($playlist === null) {
            return ['success' => false, 'error' => 'Invalid playlist'];
        }
        $playlist->update(['share_token' => null]);

        return ['success' => true];
    }

    /** Delete a playlist (songs cascade); GC uploads; repoint active slug. */
    public function deletePlaylist(Request $request, User $user): array
    {
        $slug = $this->strInput($request, 'playlist');
        $playlist = $this->findPlaylist($user, $slug);

        if ($playlist === null) {
            return ['success' => false, 'error' => 'Invalid playlist'];
        }

        // Collect uploaded-file URLs before the song rows cascade away.
        $urls = [];
        foreach ($playlist->songs as $song) {
            $urls[] = $song->mp3_url;
            $urls[] = $song->cover;
        }

        $playlist->delete();
        $this->deleteOrphanedUploads($user, $urls);

        $remaining = $user->playlists()->orderBy('position')->value('slug');
        if ($user->active_playlist_slug === $slug) {
            $user->active_playlist_slug = $remaining;
        }
        $user->recently_played = array_values(array_filter(
            $user->recently_played ?? [], fn ($id) => $id !== $slug
        ));
        $user->save();

        return ['success' => true, 'activePlaylist' => $remaining ?? 'favorites'];
    }
}

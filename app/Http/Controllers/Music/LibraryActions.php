<?php

namespace App\Http\Controllers\Music;

use App\Models\Playlist;
use App\Models\Song;
use App\Models\User;
use App\Support\LibraryLimits;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * What the actions of POST /save-music share: finding a playlist or a song of
 * this user, checking that a song is the one the page means, and reading
 * what the page sends.
 */
abstract class LibraryActions
{
    /** The 'favorites' playlist slug — the heart button's target. */
    protected const FAVORITES_SLUG = 'favorites';

    /**
     * Legacy active-playlist resolution: the stored active slug, else the
     * user's first playlist key, else 'favorites'.
     */
    protected function activeSlug(User $user): string
    {
        if (is_string($user->active_playlist_slug) && $user->active_playlist_slug !== '') {
            return $user->active_playlist_slug;
        }

        return $user->playlists()->value('slug') ?? 'favorites';
    }

    protected function findPlaylist(User $user, string $slug): ?Playlist
    {
        if ($slug === '') {
            return null;
        }

        return $user->playlists()->where('slug', $slug)->first();
    }

    /** Songs keep contiguous 0..n-1 positions, so position == legacy index. */
    protected function songAt(Playlist $playlist, int $index): ?Song
    {
        if ($index < 0) {
            return null;
        }

        return $playlist->songs()->where('position', $index)->first();
    }

    /**
     * Whether a song edit by position means the song at that position. The
     * page sends the song's key (script.js songPlayKey, Song::keyFor here), so
     * an out-of-date page (opened offline, or the list changed on another
     * device) is refused instead of changing or deleting another song, and
     * reloads the list. Pages from before the key was sent don't send one:
     * those still pass, unless $required.
     */
    protected function sameSong(Song $song, mixed $key, bool $required = false): bool
    {
        if ($key === null || $key === '') {
            return ! $required;
        }
        if (! is_string($key)) {
            return false;
        }
        // TrimStrings already trimmed the page's key: trim this one the same way
        $mine = Str::trim($song->frontendKey());
        if ($key === $mine) {
            return true;
        }

        // A song with no id is known by "title|artist", trimmed and lowercased
        // on both sides; JavaScript trims more kinds of space than PHP, and
        // case rules can differ, so compare those without spaces or case.
        $loose = fn (string $k): string => mb_strtolower((string) preg_replace('/[\s\x{00A0}\x{FEFF}\x{2000}-\x{200B}\x{3000}]+/u', '', $k));

        return str_starts_with($key, 'tt:') && str_starts_with($mine, 'tt:') && $loose($key) === $loose($mine);
    }

    /**
     * Remove uploaded files (/media/{uuid}.{ext} URLs) that no remaining song
     * of this user references — keeps per-user storage from growing forever.
     * Runs after the deleting song row is gone; copies share the same URL, so
     * a file survives as long as any copy still points at it.
     */
    protected function deleteOrphanedUploads(User $user, array $urls): void
    {
        foreach ($urls as $url) {
            if (! is_string($url) || ! preg_match('#^/media/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[a-z0-9]{1,5})$#', $url, $m)) {
                continue;
            }

            $stillUsed = Song::whereIn('playlist_id', $user->playlists()->select('id'))
                ->where(fn ($q) => $q->where('mp3_url', $url)->orWhere('cover', $url))
                ->exists();

            if (! $stillUsed) {
                Storage::disk((string) config('filesystems.uploads', 'local'))
                    ->delete('music/'.$user->id.'/'.$m[1]);
            }
        }
    }

    /** String-or-empty request input (legacy treated non-strings as invalid). */
    protected function strInput(Request $request, string $key): string
    {
        $value = $request->input($key, '');

        return is_string($value) ? $value : '';
    }

    /**
     * Reject any URL that isn't plain http(s) or root-relative. Blocks
     * javascript:, data:, file:, blob:, vbscript:, etc. — these are
     * XSS / SSRF / exfil sinks once a song field is rendered into
     * <img src> / <audio src>. Empty string is allowed.
     */
    protected function sanitizeUrl(mixed $value): string
    {
        if ($value === null || $value === '' || ! is_scalar($value)) {
            return '';
        }
        $str = trim((string) $value);
        if ($str === '' || ! LibraryLimits::fits($str)) {
            return '';
        }
        // Allow http(s) absolute URLs and root-relative paths only.
        if (preg_match('#^https?://[^\s<>"\']+$#i', $str)) {
            return $str;
        }
        if (preg_match('#^/[^\s<>"\']*$#', $str)) {
            return $str;
        }

        return '';
    }
}

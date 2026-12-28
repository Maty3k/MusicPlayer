<?php

namespace App\Http\Controllers\Music;

use App\Models\Playlist;
use App\Models\Song;
use App\Models\User;
use App\Support\LibraryLimits;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * The actions of POST /save-music on songs: adding them (one, or an import's
 * batch), deleting, moving, copying and liking them, and searching for one
 * in the whole library. MusicController runs them (which one, and in a
 * transaction).
 */
class SongActions extends LibraryActions
{
    /**
     * Add a new song to the current playlist, or to the playlist `playlist`
     * names (the phone's "Add songs to" picker). Only a plain add moves the
     * playlist's resume point.
     */
    public function addSong(Request $request, User $user): array
    {
        $song = $request->input('song');
        $activeSlug = $this->activeSlug($user);
        $targeted = $request->has('playlist');
        $slug = $targeted ? $this->strInput($request, 'playlist') : $activeSlug;
        $playlist = $this->findPlaylist($user, $slug);

        if (! preg_match('/^[A-Za-z0-9_-]{1,64}$/', $slug)
            || ($playlist === null && $slug !== 'favorites')) {
            // Only ever auto-create the default 'favorites' playlist (the
            // bootstrap case); never auto-vivify an unknown, attacker-chosen key.
            return ['success' => false, 'error' => $targeted ? 'Invalid playlist' : 'Invalid active playlist'];
        }

        if (! is_array($song) || $this->songText($song['title'] ?? '') === '') {
            return ['success' => false, 'error' => 'Missing song data'];
        }

        if ($playlist === null) {
            $playlist = $user->playlists()->create([
                'slug' => 'favorites',
                'name' => 'Favorites',
                'color' => '#d4a574',
                'current_index' => 0,
                'source' => 'user',
                'position' => ((int) ($user->playlists()->max('position') ?? -1)) + 1,
            ]);
        }

        // Batch imports of downloaded files send link=true: when an uploaded
        // MP3 matches a song already in the playlist (same track, streaming
        // source), attach the file to that song as its offline copy instead
        // of creating a duplicate entry.
        $mp3Url = $this->sanitizeUrl($song['mp3_url'] ?? '');
        if ($request->boolean('link') && $mp3Url !== '') {
            $match = $this->findLinkableSong(
                $playlist,
                $this->songText($song['title'] ?? ''),
                $this->songText($song['artist'] ?? '')
            );
            if ($match !== null) {
                $match->update([
                    'mp3_url' => $mp3Url,
                    'album' => $match->album !== '' ? $match->album : $this->songText($song['album'] ?? ''),
                    'cover' => $match->cover !== '' ? $match->cover : $this->sanitizeUrl($song['cover'] ?? ''),
                ]);

                return ['success' => true, 'linked' => true, 'index' => (int) $match->position];
            }
        }

        // Only well-formed ids reach the players (a crafted value must never
        // land in the iframe / SDK), and a song needs at least one source or
        // it would sit in the playlist unplayable.
        $youtubeId = (string) ($song['youtube_id'] ?? '');
        $youtubeId = preg_match('/^[A-Za-z0-9_-]{11}$/', $youtubeId) ? $youtubeId : '';
        $spotifyId = (string) ($song['spotify_id'] ?? '');
        $spotifyId = preg_match('/^[A-Za-z0-9]{22}$/', $spotifyId) ? $spotifyId : '';
        if ($youtubeId === '' && $spotifyId === '' && $mp3Url === '') {
            return ['success' => false, 'error' => 'No playable source: paste a YouTube link, a Spotify track link, or an MP3 URL'];
        }

        if (LibraryLimits::songsLeft($user, $playlist) < 1) {
            return ['success' => false, 'error' => LibraryLimits::songsFullMessage()];
        }

        $newIndex = $playlist->songs()->count();
        $playlist->songs()->create([
            'position' => $newIndex,
            'title' => $this->songText($song['title'] ?? ''),
            'artist' => $this->songText($song['artist'] ?? ''),
            'album' => $this->songText($song['album'] ?? ''),
            'cover' => $this->sanitizeUrl($song['cover'] ?? ''),
            'youtube_id' => $youtubeId,
            'mp3_url' => $mp3Url,
            'spotify_id' => $spotifyId,
        ]);
        // A plain add makes the new song current (the client plays it); a
        // targeted one (the phone's "Add songs to") leaves what's playing be.
        if (! $targeted) {
            $playlist->update(['current_index' => $newIndex]);
        }

        return ['success' => true, 'index' => $newIndex];
    }

    /** Max songs a single batch-import request may add. */
    private const BATCH_LIMIT = 200;

    /**
     * Add many songs in one transaction — the bulk import path (paste-a-list,
     * YouTube/Spotify playlist). Songs go to a new playlist when
     * `newPlaylist` names one, to the playlist `playlist` names (the later
     * chunks of that same import), or else to the current playlist. Skips
     * entries already in the target (same youtube_id, or same title+artist)
     * so re-running an import doesn't duplicate. Returns how many were added
     * vs skipped, and which playlist they went to.
     */
    public function addBatch(Request $request, User $user): array
    {
        $songs = $request->input('songs');
        if (! is_array($songs) || $songs === []) {
            return ['success' => false, 'error' => 'No songs to import'];
        }
        if (count($songs) > self::BATCH_LIMIT) {
            return ['success' => false, 'error' => 'Too many songs at once (max '.self::BATCH_LIMIT.')'];
        }

        if ($request->has('newPlaylist')) {
            // Asked before the playlist is made, so a refusal leaves no empty
            // one behind.
            if (LibraryLimits::playlistsLeft($user) < 1) {
                return ['success' => false, 'error' => LibraryLimits::playlistsFullMessage()];
            }
            if (count($songs) > LibraryLimits::songsLeft($user, null)) {
                return ['success' => false, 'error' => LibraryLimits::songsFullMessage()];
            }
            $playlist = $this->createImportPlaylist($user, $this->strInput($request, 'newPlaylist'));
        } elseif ($request->has('playlist')) {
            $playlist = $this->findPlaylist($user, $this->strInput($request, 'playlist'));
            if ($playlist === null) {
                return ['success' => false, 'error' => 'Invalid playlist'];
            }
        } else {
            $activeSlug = $this->activeSlug($user);
            $playlist = $this->findPlaylist($user, $activeSlug);

            if (! preg_match('/^[A-Za-z0-9_-]{1,64}$/', $activeSlug)
                || ($playlist === null && $activeSlug !== 'favorites')) {
                return ['success' => false, 'error' => 'Invalid active playlist'];
            }
            if ($playlist === null) {
                $playlist = $user->playlists()->create([
                    'slug' => 'favorites',
                    'name' => 'Favorites',
                    'color' => '#d4a574',
                    'current_index' => 0,
                    'source' => 'user',
                    'position' => ((int) ($user->playlists()->max('position') ?? -1)) + 1,
                ]);
            }
        }

        // A batch that would not fit is refused whole: an import is never cut
        // short without saying so.
        if (count($songs) > LibraryLimits::songsLeft($user, $playlist)) {
            return ['success' => false, 'error' => LibraryLimits::songsFullMessage()];
        }

        // Existing songs, keyed for dedupe (by youtube_id and by title|artist).
        $existing = $playlist->songs()->get(['title', 'artist', 'youtube_id']);
        $haveYt = $existing->pluck('youtube_id')->filter()->map(fn ($v) => (string) $v)->flip();
        $haveKey = $existing
            ->mapWithKeys(fn ($s) => [mb_strtolower(trim($s->title).'|'.trim($s->artist)) => true]);

        $position = $playlist->songs()->count();
        $added = 0;
        $skipped = 0;
        $seenYt = [];
        $seenKey = [];

        foreach ($songs as $song) {
            $title = is_array($song) ? $this->songText($song['title'] ?? '') : '';
            if ($title === '') {
                $skipped++;

                continue;
            }
            $artist = $this->songText($song['artist'] ?? '');
            // Client-supplied ids (from search results) — accept only the
            // canonical forms (11-char YouTube, 22-char Spotify), blank anything
            // else so a crafted value can never reach the players.
            $yt = is_string($song['youtube_id'] ?? null) ? $song['youtube_id'] : '';
            $yt = preg_match('/^[A-Za-z0-9_-]{11}$/', $yt) ? $yt : '';
            $spotifyId = is_string($song['spotify_id'] ?? null) ? $song['spotify_id'] : '';
            $spotifyId = preg_match('/^[A-Za-z0-9]{22}$/', $spotifyId) ? $spotifyId : '';
            $key = mb_strtolower(trim($title).'|'.trim($artist));

            $dupeYt = $yt !== '' && ($haveYt->has($yt) || isset($seenYt[$yt]));
            $dupeKey = isset($haveKey[$key]) || isset($seenKey[$key]);
            if ($dupeYt || $dupeKey) {
                $skipped++;

                continue;
            }

            $playlist->songs()->create([
                'position' => $position,
                'title' => $title,
                'artist' => $artist,
                'album' => $this->songText($song['album'] ?? ''),
                'cover' => $this->sanitizeUrl($song['cover'] ?? ''),
                'youtube_id' => $yt,
                'mp3_url' => $this->sanitizeUrl($song['mp3_url'] ?? ''),
                'spotify_id' => $spotifyId,
            ]);
            if ($yt !== '') {
                $seenYt[$yt] = true;
            }
            $seenKey[$key] = true;
            $position++;
            $added++;
        }

        return [
            'success' => true,
            'added' => $added,
            'skipped' => $skipped,
            'total' => $position,
            'playlistId' => $playlist->slug,
        ];
    }

    /**
     * A playlist for an import, named after its source (a YouTube or Spotify
     * playlist title can run past the 30 characters a hand-made name gets,
     * so allow up to 90, like copying a shared playlist).
     */
    private function createImportPlaylist(User $user, string $name): Playlist
    {
        $name = Str::limit(trim(preg_replace('/\s+/u', ' ', $name) ?? ''), 90, '');

        do {
            $slug = 'pl-'.strtolower(Str::random(10));
        } while ($user->playlists()->where('slug', $slug)->exists());

        return $user->playlists()->create([
            'slug' => $slug,
            'name' => $name !== '' ? $name : 'Imported playlist',
            'color' => '#d4a574',
            'current_index' => 0,
            'source' => 'user',
            'position' => ((int) ($user->playlists()->max('position') ?? -1)) + 1,
        ]);
    }

    /** Delete a song and reindex; legacy 3-branch currentIndex adjustment. */
    public function deleteSong(Request $request, User $user): array
    {
        $index = filter_var($request->input('index'), FILTER_VALIDATE_INT);
        $slug = $request->input('playlist') ?? $this->activeSlug($user);
        $playlist = is_string($slug) ? $this->findPlaylist($user, $slug) : null;

        if ($index === false || $index < 0 || $playlist === null
            || ($victim = $this->songAt($playlist, $index)) === null
            || ! $this->sameSong($victim, $request->input('key'))) {
            return ['success' => false, 'error' => 'Invalid song index'];
        }

        $uploads = [$victim->mp3_url, $victim->cover];
        $victim->delete();
        $this->deleteOrphanedUploads($user, $uploads);
        $this->reindexSongs($playlist);

        $total = $playlist->songs()->count();
        $cur = (int) $playlist->current_index;
        if ($total === 0) {
            $newIndex = 0;
        } elseif ($index < $cur || $cur >= $total) {
            $newIndex = max(0, $cur - 1);
        } else {
            $newIndex = $cur;
        }
        $playlist->update(['current_index' => $newIndex]);

        return ['success' => true, 'newIndex' => $newIndex];
    }

    /** Move a song to the end of another playlist; fix source currentIndex. */
    public function moveSong(Request $request, User $user): array
    {
        $fromSlug = $request->input('fromPlaylist', '');
        $toSlug = $request->input('toPlaylist', '');
        $songIndex = filter_var($request->input('songIndex'), FILTER_VALIDATE_INT);

        if ($fromSlug === $toSlug) {
            return ['success' => false, 'error' => 'Cannot move to same playlist'];
        }

        $from = is_string($fromSlug) ? $this->findPlaylist($user, $fromSlug) : null;
        $to = is_string($toSlug) ? $this->findPlaylist($user, $toSlug) : null;

        if ($songIndex === false || $songIndex < 0 || $from === null || $to === null
            || ($song = $this->songAt($from, $songIndex)) === null
            || ! $this->sameSong($song, $request->input('key'))) {
            return ['success' => false, 'error' => 'Invalid playlist or song index'];
        }
        if ($to->songs()->count() >= LibraryLimits::max('playlist_songs')) {
            return ['success' => false, 'error' => LibraryLimits::songsFullMessage()];
        }

        // Append to target, remove from source.
        $song->playlist_id = $to->id;
        $song->position = $to->songs()->count();
        $song->save();
        $this->reindexSongs($from);

        // Fix currentIndex for the source playlist (legacy math: no change in
        // the remaining case).
        $total = $from->songs()->count();
        $cur = (int) $from->current_index;
        if ($total === 0) {
            $from->update(['current_index' => 0]);
        } elseif ($songIndex < $cur || $cur >= $total) {
            $from->update(['current_index' => max(0, $cur - 1)]);
        }

        return [
            'success' => true,
            'newIndex' => (int) $from->current_index,
            'fromCount' => $total,
            'toCount' => $to->songs()->count(),
        ];
    }

    /** Copy a song to the end of another playlist. */
    public function copySong(Request $request, User $user): array
    {
        $fromSlug = $request->input('fromPlaylist', '');
        $toSlug = $request->input('toPlaylist', '');
        $songIndex = filter_var($request->input('songIndex'), FILTER_VALIDATE_INT);

        if ($fromSlug === $toSlug) {
            return ['success' => false, 'error' => 'Cannot copy to same playlist'];
        }

        $from = is_string($fromSlug) ? $this->findPlaylist($user, $fromSlug) : null;
        $to = is_string($toSlug) ? $this->findPlaylist($user, $toSlug) : null;

        if ($songIndex === false || $songIndex < 0 || $from === null || $to === null
            || ($song = $this->songAt($from, $songIndex)) === null
            || ! $this->sameSong($song, $request->input('key'))) {
            return ['success' => false, 'error' => 'Invalid playlist or song index'];
        }
        if (LibraryLimits::songsLeft($user, $to) < 1) {
            return ['success' => false, 'error' => LibraryLimits::songsFullMessage()];
        }

        $to->songs()->create([
            'position' => $to->songs()->count(),
            'title' => $song->title,
            'artist' => $song->artist,
            'album' => $song->album,
            'cover' => $song->cover,
            'youtube_id' => $song->youtube_id,
            'mp3_url' => $song->mp3_url,
            'spotify_id' => $song->spotify_id,
        ]);

        return [
            'success' => true,
            'toCount' => $to->songs()->count(),
        ];
    }

    /**
     * Toggle a song in the user's Favorites playlist (the heart button). Adds
     * it if absent, removes it if already there — matched by the shared song
     * key so the same track is recognised across playlists. Returns the new
     * favorited state.
     */
    public function favorite(Request $request, User $user): array
    {
        $song = $request->input('song');
        if (! is_array($song) || empty($song['title'])) {
            return ['success' => false, 'error' => 'Missing song data'];
        }

        $title = mb_substr((string) $song['title'], 0, 300);
        $artist = mb_substr((string) ($song['artist'] ?? ''), 0, 300);
        // Match by the song's real youtube_id (verbatim, column-bounded), NOT an
        // 11-char-only blank — the library stores ids verbatim, so blanking here
        // would make the favorite's key diverge from the row's and desync the heart.
        $yt = mb_substr((string) ($song['youtube_id'] ?? ''), 0, 20);
        $spotify = mb_substr((string) ($song['spotify_id'] ?? ''), 0, 40);
        $mp3 = $this->sanitizeUrl($song['mp3_url'] ?? '');
        $key = Song::keyFor($yt, $spotify, $mp3, $title, $artist);

        $fav = $this->findPlaylist($user, self::FAVORITES_SLUG);

        // Already a favorite? Remove it (unfavorite).
        if ($fav !== null) {
            foreach ($fav->songs as $existing) {
                if ($existing->frontendKey() === $key) {
                    $removedPos = (int) $existing->position;
                    $uploads = [$existing->mp3_url, $existing->cover];
                    $existing->delete();
                    $this->deleteOrphanedUploads($user, $uploads);
                    $this->reindexSongs($fav);

                    // Same current_index adjustment deleteSong makes: shift down
                    // when a song before the current one is removed, else clamp.
                    $total = $fav->songs()->count();
                    $cur = (int) $fav->current_index;
                    if ($total === 0) {
                        $newIndex = 0;
                    } elseif ($removedPos < $cur || $cur >= $total) {
                        $newIndex = max(0, $cur - 1);
                    } else {
                        $newIndex = $cur;
                    }
                    $fav->update(['current_index' => $newIndex]);

                    return ['success' => true, 'favorited' => false, 'key' => $key];
                }
            }
        }

        // Not a favorite yet — add it (creating the Favorites playlist if needed).
        if (LibraryLimits::songsLeft($user, $fav) < 1) {
            return ['success' => false, 'error' => LibraryLimits::songsFullMessage()];
        }
        if ($fav === null) {
            $fav = $user->playlists()->create([
                'slug' => self::FAVORITES_SLUG,
                'name' => 'Favorites',
                'color' => '#d4a574',
                'current_index' => 0,
                'source' => 'user',
                'position' => ((int) ($user->playlists()->max('position') ?? -1)) + 1,
            ]);
        }

        $fav->songs()->create([
            'position' => $fav->songs()->count(),
            'title' => $title,
            'artist' => $artist,
            'album' => mb_substr((string) ($song['album'] ?? ''), 0, 300),
            'cover' => $this->sanitizeUrl($song['cover'] ?? ''),
            'youtube_id' => $yt,
            'mp3_url' => $mp3,
            'spotify_id' => $spotify,
        ]);

        return ['success' => true, 'favorited' => true, 'key' => $key];
    }

    /**
     * Search every song in the user's library (across all playlists) by
     * title/artist — the global "find any song" box. Returns matches with their
     * home playlist + position so the client can jump to and play them.
     */
    public function searchLibrary(Request $request, User $user): array
    {
        $q = trim((string) $request->input('q', ''));
        if (mb_strlen($q) < 2) {
            return ['success' => true, 'results' => []];
        }
        // Escape LIKE wildcards so a literal % or _ in the query matches itself.
        // An explicit ESCAPE clause is required — SQLite has no default escape
        // char, so the backslashes would otherwise be matched literally.
        $like = '%'.str_replace(['\\', '%', '_'], ['\\\\', '\%', '\_'], $q).'%';

        $songs = Song::whereIn('playlist_id', $user->playlists()->select('id'))
            ->where(fn ($query) => $query
                ->whereRaw('title LIKE ? ESCAPE ?', [$like, '\\'])
                ->orWhereRaw('artist LIKE ? ESCAPE ?', [$like, '\\']))
            ->with('playlist:id,slug,name,color')
            ->orderBy('title')
            ->limit(40)
            ->get();

        $results = $songs
            ->filter(fn (Song $s) => $s->playlist !== null)
            ->map(fn (Song $s) => $s->toFrontend() + [
                'position' => (int) $s->position,
                'playlistSlug' => $s->playlist->slug,
                'playlistName' => $s->playlist->name,
                'playlistColor' => $s->playlist->color,
            ])
            ->values()
            ->all();

        return ['success' => true, 'results' => $results];
    }

    /** Rewrite positions to 0..n-1 after a removal. */
    private function reindexSongs(Playlist $playlist): void
    {
        foreach ($playlist->songs()->get()->values() as $i => $song) {
            if ((int) $song->position !== $i) {
                $song->update(['position' => $i]);
            }
        }
    }

    /**
     * Find a song in the playlist that an uploaded file can attach to:
     * same track by normalized title/artist, no local copy yet. Titles
     * must match exactly (post-normalization); artists match loosely —
     * "Shakira" from an ID3 tag should hit "Shakira ft. Wyclef Jean".
     */
    private function findLinkableSong(Playlist $playlist, string $title, string $artist): ?Song
    {
        $wantTitle = $this->normalizeForMatch($title);
        if ($wantTitle === '') {
            return null;
        }
        $wantArtist = $this->normalizeForMatch($artist);

        foreach ($playlist->songs()->where('mp3_url', '')->get() as $candidate) {
            if ($this->normalizeForMatch($candidate->title) !== $wantTitle) {
                continue;
            }
            $haveArtist = $this->normalizeForMatch($candidate->artist);
            if ($wantArtist === '' || $haveArtist === ''
                || $wantArtist === $haveArtist
                || str_contains($haveArtist, $wantArtist)
                || str_contains($wantArtist, $haveArtist)) {
                return $candidate;
            }
        }

        return null;
    }

    /**
     * Fold a title/artist down to its comparable core: lowercase, bracketed
     * qualifiers and trailing feat. credits dropped, punctuation collapsed.
     */
    private function normalizeForMatch(string $value): string
    {
        $value = mb_strtolower(trim($value));
        $value = preg_replace('/[\(\[][^\)\]]*[\)\]]/u', ' ', $value) ?? $value;
        $value = preg_replace('/\b(feat|ft)\.?\s+.*$/u', ' ', $value) ?? $value;
        $value = preg_replace('/[^\p{L}\p{N}]+/u', ' ', $value) ?? $value;

        return trim(preg_replace('/\s+/', ' ', $value) ?? $value);
    }

    /**
     * A song text field as the songs table can hold it: a string, trimmed,
     * at most 300 characters. One over-long or malformed title from an
     * import must not fail the whole batch it arrived in.
     */
    private function songText(mixed $value): string
    {
        return is_scalar($value) ? mb_substr(trim((string) $value), 0, 300) : '';
    }
}

<?php

namespace App\Http\Controllers\Music;

use App\Models\Song;
use App\Models\User;
use App\Support\LibraryLimits;
use Illuminate\Http\Request;

/**
 * The actions of POST /save-music on the player's state: which playlist and
 * song play, what was played (the history and the stats made from it), and
 * everything the page loads at once. MusicController runs them (which one,
 * and in a transaction).
 */
class PlayerActions extends LibraryActions
{
    /**
     * Save the song that plays. Plain: in the active playlist. With
     * `playlist`: in that playlist only (the phone names the playing list,
     * which may differ from the one on screen). `activate` (sent when the
     * phone starts a playlist it was only showing) also makes it the active
     * one and bumps it in recently-played. A refused request writes nothing.
     */
    public function switchSong(Request $request, User $user): array
    {
        $index = (int) $request->input('index', 0);

        if (! $request->has('playlist')) {
            $playlist = $this->findPlaylist($user, $this->activeSlug($user));

            if ($playlist !== null && $this->songAt($playlist, $index) !== null) {
                $playlist->update(['current_index' => $index]);

                return ['success' => true];
            }

            return ['success' => false, 'error' => 'Invalid song index'];
        }

        // Targeted: never fall back to the active playlist.
        $slug = $this->strInput($request, 'playlist');
        $playlist = $this->findPlaylist($user, $slug);
        if ($playlist === null) {
            return ['success' => false, 'error' => 'Invalid playlist'];
        }
        if ($this->songAt($playlist, $index) === null) {
            return ['success' => false, 'error' => 'Invalid song index'];
        }

        $playlist->update(['current_index' => $index]);
        if (! $request->boolean('activate')) {
            return ['success' => true];
        }

        $recent = $user->recently_played ?? [];
        if ($slug !== $this->activeSlug($user)) {
            $recent = $this->bumpRecent($recent, $slug);
            $user->active_playlist_slug = $slug;
            $user->recently_played = $recent;
            $user->save();
        }

        return ['success' => true, 'recentlyPlayed' => $recent];
    }

    /** Switch to a different playlist; updates recently-played (front, max 4). */
    public function switchPlaylist(Request $request, User $user): array
    {
        $slug = $this->strInput($request, 'playlist');
        $playlist = $this->findPlaylist($user, $slug);

        if ($playlist === null) {
            return ['success' => false, 'error' => 'Invalid playlist'];
        }

        $recent = $this->bumpRecent($user->recently_played ?? [], $slug);

        $user->active_playlist_slug = $slug;
        $user->recently_played = $recent;
        $user->save();

        return [
            'success' => true,
            'playlist' => $playlist->toFrontend(),
            'playlistId' => $slug,
            'recentlyPlayed' => $recent,
        ];
    }

    /**
     * Record that a song started playing. Upserts one row per distinct song
     * (dedupe_key), bumping played_at on a replay so "recently played" reorders
     * without piling up duplicate rows. Fires for playlist taps, autoplay, and
     * radio/discover previews (every real start funnels through here from JS).
     */
    public function recordPlay(Request $request, User $user): array
    {
        $song = $request->input('song');
        if (! is_array($song) || empty($song['title'])) {
            return ['success' => false, 'error' => 'Missing song data'];
        }

        // Clamp to the column limits — an over-length title/artist/album/
        // spotify_id would otherwise throw a QueryException (500) on a strict
        // DB like the prod Postgres; SQLite in tests silently truncates.
        $title = mb_substr((string) $song['title'], 0, 300);
        $artist = mb_substr((string) ($song['artist'] ?? ''), 0, 300);
        $album = mb_substr((string) ($song['album'] ?? ''), 0, 300);
        // Client-supplied id: accept only the canonical 11-char YouTube form,
        // blank anything else (same guard as addBatch) so a crafted value can
        // never reach the player/iframe when this song is replayed.
        $yt = (string) ($song['youtube_id'] ?? '');
        $yt = preg_match('/^[A-Za-z0-9_-]{11}$/', $yt) ? $yt : '';
        $spotify = mb_substr((string) ($song['spotify_id'] ?? ''), 0, 40);
        $mp3 = $this->sanitizeUrl($song['mp3_url'] ?? '');
        $cover = $this->sanitizeUrl($song['cover'] ?? '');
        $key = $this->playKey($yt, $spotify, $mp3, $title, $artist);

        // Delete-then-insert (not updateOrCreate) so a replay gets a fresh row
        // with a higher id — recentSongs tiebreaks on id, which stays correct
        // even when several plays land in the same clock second (played_at ties).
        // Carry the lifetime play_count across the delete so stats can rank by it.
        $existing = $user->plays()->where('dedupe_key', $key)->first();
        $playCount = ($existing !== null ? (int) $existing->play_count : 0) + 1;
        $user->plays()->where('dedupe_key', $key)->delete();
        $user->plays()->create([
            'dedupe_key' => $key,
            'title' => $title,
            'artist' => $artist,
            'album' => $album,
            'cover' => $cover,
            'youtube_id' => $yt,
            'mp3_url' => $mp3,
            'spotify_id' => $spotify,
            'played_at' => now(),
            'play_count' => $playCount,
        ]);

        // Append to the play-events log too (powers windowed stats).
        $user->playEvents()->create([
            'dedupe_key' => $key,
            'title' => $title,
            'artist' => $artist,
            'cover' => $cover,
            'played_at' => now(),
        ]);
        // Keep the log bounded — but only check occasionally: the offset lookup
        // is too costly to run on every play when pruning is needed at most
        // once per MAX_PLAY_EVENTS plays.
        if (random_int(1, 100) === 1) {
            $cutoffId = $user->playEvents()->orderByDesc('id')->skip(self::MAX_PLAY_EVENTS)->limit(1)->value('id');
            if ($cutoffId !== null) {
                $user->playEvents()->where('id', '<=', $cutoffId)->delete();
            }
            // The per-song history too: a replay gets a fresh, higher id, so
            // the lowest ids are the songs not heard for longest.
            $oldestKept = $user->plays()->orderByDesc('id')->skip(LibraryLimits::max('plays'))->limit(1)->value('id');
            if ($oldestKept !== null) {
                $user->plays()->where('id', '<=', $oldestKept)->delete();
            }
        }

        return ['success' => true];
    }

    /** Cap on the per-user play-events log. */
    private const MAX_PLAY_EVENTS = 10000;

    /**
     * Listening stats for the profile panel. "All time" reads the persisted
     * plays table (backfilled, uncapped lifetime counts); week/month/year read
     * the play-events log so each play counts within its window. Either way:
     * top songs, top artists, and play/song/artist counts.
     */
    public function stats(Request $request, User $user): array
    {
        $range = (string) $request->input('range', 'all');
        if (! in_array($range, ['week', 'month', 'year', 'all'], true)) {
            $range = 'all';
        }

        $data = $range === 'all'
            ? $this->allTimeStats($user)
            : $this->windowStats($user, $range);

        return ['success' => true, 'range' => $range] + ['stats' => $data];
    }

    /** All-time stats from the plays table (lifetime play_count, uncapped). */
    private function allTimeStats(User $user): array
    {
        $counts = $user->plays()
            ->selectRaw("COALESCE(SUM(play_count), 0) as total, COUNT(*) as songs, COUNT(DISTINCT CASE WHEN artist <> '' THEN artist END) as artists")
            ->first();

        $topSongs = $user->plays()
            ->orderByDesc('play_count')
            ->orderByDesc('played_at')
            ->limit(8)
            ->get()
            ->map(fn ($p) => [
                'title' => (string) $p->title,
                'artist' => (string) ($p->artist ?? ''),
                'cover' => (string) ($p->cover ?? ''),
                'plays' => (int) $p->play_count,
            ])
            ->all();

        $topArtists = $user->plays()
            ->where('artist', '!=', '')
            ->selectRaw('artist, SUM(play_count) as plays')
            ->groupBy('artist')
            ->orderByDesc('plays')
            ->limit(6)
            ->get()
            ->map(fn ($r) => ['artist' => (string) $r->artist, 'plays' => (int) $r->plays])
            ->all();

        return [
            'totalPlays' => (int) ($counts->total ?? 0),
            'distinctSongs' => (int) ($counts->songs ?? 0),
            'distinctArtists' => (int) ($counts->artists ?? 0),
            'topSongs' => $topSongs,
            'topArtists' => $topArtists,
        ];
    }

    /** Windowed stats (week/month/year) from the play-events log. */
    private function windowStats(User $user, string $range): array
    {
        // NoOverflow so month-end/leap-day don't shift the window forward.
        $start = match ($range) {
            'week' => now()->subWeek(),
            'month' => now()->subMonthNoOverflow(),
            default => now()->subYearNoOverflow(),
        };
        $scoped = fn () => $user->playEvents()->where('played_at', '>=', $start);

        $counts = $scoped()
            ->selectRaw("COUNT(*) as total, COUNT(DISTINCT dedupe_key) as songs, COUNT(DISTINCT CASE WHEN artist <> '' THEN artist END) as artists")
            ->first();

        $songRows = $scoped()
            ->selectRaw('dedupe_key, COUNT(*) as plays, MAX(played_at) as last_played')
            ->groupBy('dedupe_key')
            ->orderByDesc('plays')
            ->orderByDesc('last_played')
            ->limit(8)
            ->get();

        // Enrich display fields from the plays snapshot (latest cover/title),
        // so a per-event MAX(cover) can't surface a stale/wrong thumbnail.
        $snap = $user->plays()
            ->whereIn('dedupe_key', $songRows->pluck('dedupe_key')->all())
            ->get()
            ->keyBy('dedupe_key');
        $topSongs = $songRows->map(function ($r) use ($snap) {
            $p = $snap->get($r->dedupe_key);

            return [
                'title' => (string) ($p->title ?? ''),
                'artist' => (string) ($p->artist ?? ''),
                'cover' => (string) ($p->cover ?? ''),
                'plays' => (int) $r->plays,
            ];
        })->all();

        $topArtists = $scoped()
            ->where('artist', '!=', '')
            ->selectRaw('artist, COUNT(*) as plays, MAX(played_at) as last_played')
            ->groupBy('artist')
            ->orderByDesc('plays')
            ->orderByDesc('last_played')
            ->limit(6)
            ->get()
            ->map(fn ($r) => ['artist' => (string) $r->artist, 'plays' => (int) $r->plays])
            ->all();

        return [
            'totalPlays' => (int) ($counts->total ?? 0),
            'distinctSongs' => (int) ($counts->songs ?? 0),
            'distinctArtists' => (int) ($counts->artists ?? 0),
            'topSongs' => $topSongs,
            'topArtists' => $topArtists,
        ];
    }

    /** Return all data in one call (for the initial load). */
    public function getAll(User $user): array
    {
        $user->load('playlists.songs');

        $playlists = [];
        foreach ($user->playlists as $playlist) {
            $playlists[$playlist->slug] = $playlist->toFrontend();
        }

        // Derive favorite keys from the already-loaded collection (no extra queries).
        $favPlaylist = $user->playlists->firstWhere('slug', self::FAVORITES_SLUG);
        $favoriteKeys = $favPlaylist
            ? $favPlaylist->songs->map(fn (Song $s) => $s->frontendKey())->unique()->values()->all()
            : [];

        return [
            'success' => true,
            'activePlaylist' => $this->activeSlug($user),
            'recentlyPlayed' => $user->recently_played ?? [],
            'recentSongs' => $user->recentSongs(),
            'favoriteKeys' => $favoriteKeys,
            'playlists' => $playlists,
        ];
    }

    /** Recently-played order: `$slug` to the front, no duplicates, at most 4. */
    private function bumpRecent(array $recent, string $slug): array
    {
        $recent = array_values(array_filter($recent, fn ($id) => $id !== $slug));
        array_unshift($recent, $slug);

        return array_slice($recent, 0, 4);
    }

    /**
     * Stable per-song identity for dedupe: prefer the streaming id, fall back
     * to a hash of title|artist so songs with no id still collapse on replay.
     */
    private function playKey(string $yt, string $spotify, string $mp3, string $title, string $artist): string
    {
        if ($yt !== '') {
            return 'yt:'.$yt;
        }
        if ($spotify !== '') {
            return 'sp:'.$spotify;
        }
        if ($mp3 !== '') {
            return 'mp3:'.md5($mp3);
        }

        return 'tt:'.md5(mb_strtolower(trim($title).'|'.trim($artist)));
    }
}

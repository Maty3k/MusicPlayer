<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Cache;

#[Fillable(['name', 'email', 'password', 'member_number', 'spotify_user_id', 'spotify_account_id', 'active_playlist_slug', 'recently_played'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable implements MustVerifyEmail
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'recently_played' => 'array',
        ];
    }

    /**
     * Member-number and Spotify sign-in accounts never hit the email
     * verification wall: they start with no email at all, and once one is
     * attached in Settings it's a recovery convenience, not a gate — blocking
     * the player on a verification mail (which prod can't always send) would
     * lock them out.
     */
    public function hasVerifiedEmail(): bool
    {
        return $this->member_number !== null
            || $this->signsInWithSpotify()
            || $this->email_verified_at !== null;
    }

    /**
     * "Continue with Spotify" signs in to this account: it is linked to a
     * Spotify account, by the id Spotify says never changes
     * (spotify_account_id), its user id (spotify_user_id), or both.
     */
    public function signsInWithSpotify(): bool
    {
        return ! blank($this->spotify_account_id) || ! blank($this->spotify_user_id);
    }

    /** Club-card presentation of the member number: 42 → "#0042". */
    public function formattedMemberNumber(): ?string
    {
        return $this->member_number === null
            ? null
            : '#'.str_pad((string) $this->member_number, 4, '0', STR_PAD_LEFT);
    }

    public function playlists(): HasMany
    {
        return $this->hasMany(Playlist::class)->orderBy('position');
    }

    /** Per-user recently-played song history (see the Play model / plays table). */
    public function plays(): HasMany
    {
        return $this->hasMany(Play::class);
    }

    /** Append-only play log behind time-ranged listening stats. */
    public function playEvents(): HasMany
    {
        return $this->hasMany(PlayEvent::class);
    }

    /**
     * Most-recently-played songs, newest first, in the frontend song shape —
     * ready for the homescreen "recently played" shelf and for replay.
     *
     * @return array<int, array<string, string>>
     */
    public function recentSongs(int $limit = 12): array
    {
        // Order by played_at (uses the (user_id, played_at) index) with id as a
        // deterministic tiebreak — recordPlay delete-inserts on replay, so the
        // newest row also has the highest id when several plays share a second.
        return $this->plays()
            ->orderByDesc('played_at')
            ->orderByDesc('id')
            ->limit($limit)
            ->get()
            ->map(fn (Play $p) => $p->toFrontend())
            ->all();
    }

    public function spotifyToken(): HasOne
    {
        return $this->hasOne(SpotifyToken::class);
    }

    /**
     * Spotify is linked to this account on this server, for playing through
     * it: a stored token, whether or not Spotify still takes it, for a
     * Spotify account the server knows. That is the one it was linked with
     * (signsInWithSpotify, set by connecting or by "Continue with Spotify"), or
     * the one Spotify said the token is for (rememberSpotifyAccount: a
     * connection from before the server kept the account, or one whose
     * Spotify account another account here signs in with). Only the player
     * page's Web Playback SDK can tell whether the account is Premium
     * (Spotify's /v1/me no longer says, for an app on its Personal tier), so
     * the page starts the SDK for a linked account as it loads
     * (player.blade.php), and a YouTube match found when one of its Spotify
     * tracks plays isn't stored on the track (SpotifyResolveController).
     *
     * A token whose Spotify account isn't known isn't a link: the server
     * asks Spotify as the page loads (spotifyLinkUnknown). Nor is one whose
     * sign-in couldn't read it (an account Spotify's Personal tier turns
     * away, connected before the callback refused those). No query without
     * Spotify on the server; one for the token, and a cache read only for a
     * token with no Spotify account linked.
     */
    public function hasLinkedSpotify(): bool
    {
        if (empty(config('services.spotify.client_id')) || ! $this->hasSpotifyToken()) {
            return false;
        }

        return $this->signsInWithSpotify() || (string) Cache::get($this->spotifyLinkKey(), '') !== '';
    }

    /**
     * A Spotify connection the server doesn't know the Spotify account of
     * yet: a token with no Spotify account linked, and nothing learned or noted. Its
     * page asks Spotify's status as it loads, which learns the account
     * (SpotifyController::status), and meanwhile a YouTube match isn't
     * stored on its Spotify tracks (SpotifyResolveController).
     */
    public function spotifyLinkUnknown(): bool
    {
        if (empty(config('services.spotify.client_id')) || $this->signsInWithSpotify() || ! $this->hasSpotifyToken()) {
            return false;
        }

        return ! Cache::has($this->spotifyLinkKey());
    }

    /**
     * The player page asks Spotify's status as it loads: for a link not
     * known yet, unless Spotify couldn't say lately (noteAskSpotifyLater).
     */
    public function shouldAskSpotifyStatus(): bool
    {
        return $this->spotifyLinkUnknown() && ! Cache::has('spotify-ask-later:'.$this->getKey());
    }

    /**
     * Spotify said which Spotify account this account's token is for: a link
     * for playing through Spotify (hasLinkedSpotify), for a month, after
     * which the page asks again. Never a sign-in: the ids "Continue with
     * Spotify" signs in by (signsInWithSpotify) are set only by connecting
     * or signing in with Spotify.
     */
    public function rememberSpotifyAccount(string $spotifyUserId): void
    {
        Cache::put($this->spotifyLinkKey(), $spotifyUserId, now()->addDays(30));
        Cache::forget('spotify-ask-later:'.$this->getKey());
    }

    /**
     * This connection isn't a link, for now: Spotify turned the account away
     * (its Personal tier serves only the accounts the app's owner added, who
     * may add this one later). For $days it is taken as one without Spotify
     * linked.
     */
    public function noteSpotifyNotLinked(int $days): void
    {
        Cache::put($this->spotifyLinkKey(), '', now()->addDays($days));
    }

    /**
     * Spotify couldn't say whose account the token is for (it won't refresh
     * the token, or it refused or rate-limited the request): the link stays
     * unknown, so its tracks keep their keys, but its pages stop asking for
     * $minutes.
     */
    public function noteAskSpotifyLater(int $minutes): void
    {
        Cache::put('spotify-ask-later:'.$this->getKey(), true, now()->addMinutes($minutes));
    }

    /** A connection made or taken away: what was learned or noted about the last one goes */
    public function forgetSpotifyLink(): void
    {
        Cache::forget($this->spotifyLinkKey());
        Cache::forget('spotify-ask-later:'.$this->getKey());
    }

    /** The Spotify account learned for a token with no Spotify account linked, or '' for one that isn't a link */
    private function spotifyLinkKey(): string
    {
        return 'spotify-link:'.$this->getKey();
    }

    /** One query a request: the token is loaded once (never sent anywhere) */
    private function hasSpotifyToken(): bool
    {
        $this->loadMissing('spotifyToken');

        return $this->spotifyToken !== null;
    }

    /**
     * The playlist the player should show, falling back to the user's first
     * playlist (mirrors the legacy music.json activePlaylist fallback).
     */
    public function activePlaylist(): ?Playlist
    {
        $playlists = $this->playlists;
        if ($playlists->isEmpty()) {
            return null;
        }

        return $playlists->firstWhere('slug', $this->active_playlist_slug) ?? $playlists->first();
    }
}

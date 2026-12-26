<?php

namespace App\Support;

use App\Models\SpotifyToken;
use App\Models\User;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Spotify Web API access shared by the Spotify controllers and the library
 * importer: per-user OAuth tokens (refreshed on demand), the app-level
 * client-credentials token for public playlists, and thin HTTP wrappers
 * that wait out Spotify's 429s (send()).
 */
class SpotifyApi
{
    public const ACCOUNTS_URL = 'https://accounts.spotify.com/api/token';

    public const API_URL = 'https://api.spotify.com/v1';

    /**
     * What a read of a playlist's songs asks for besides paging: episodes
     * named as a type this app knows, so Spotify sends them as episodes
     * (entryTrack skips them) rather than mapped to tracks for apps that
     * never said (developer.spotify.com, Get Playlist Items:
     * additional_types).
     */
    public const PLAYLIST_ITEMS_QUERY = ['additional_types' => 'track,episode'];

    /** The longest a 429's Retry-After stops an endpoint's reads (send()): a day. */
    private const LONGEST_WAIT = 86400;

    /**
     * A playlist's songs. Spotify's February 2026 Web API changes removed
     * GET /playlists/{id}/tracks for apps like this one (its Personal tier):
     * /items replaced it, and each entry's song moved from "track" to "item"
     * (entryTrack). Read with PLAYLIST_ITEMS_QUERY and no fields filter: how
     * that treats the renamed keys isn't documented, and a filter that drops
     * "item" would read every song as missing.
     */
    public static function playlistItemsUrl(string $playlistId): string
    {
        return self::API_URL.'/playlists/'.rawurlencode($playlistId).'/items';
    }

    /**
     * How many entries a playlist has: "items.total" since February 2026
     * ("tracks.total" before, still sent for now); null when it says neither.
     */
    public static function itemCount(array $playlist): ?int
    {
        foreach (['items', 'tracks'] as $key) {
            $total = $playlist[$key]['total'] ?? null;
            if (is_numeric($total)) {
                return (int) $total;
            }
        }

        return null;
    }

    /**
     * The song in a playlist entry ("item" since February 2026, "track"
     * before) or a saved-track entry ("track"); null for anything that isn't
     * a song Spotify can play: an entry Spotify left empty (the song is no
     * longer available), a local file, a podcast episode.
     */
    public static function entryTrack(mixed $entry): ?array
    {
        if (! is_array($entry)) {
            return null;
        }
        $track = is_array($entry['item'] ?? null) ? $entry['item'] : ($entry['track'] ?? null);
        if (! is_array($track) || ! empty($entry['is_local']) || ! empty($track['is_local'])
            || ($track['type'] ?? 'track') !== 'track') {
            return null;
        }

        return $track;
    }

    /**
     * Whether a page of playlist or saved-track entries has a shape this code
     * doesn't read: entries, none of them with an "item" or "track" key
     * holding an object or null. A song Spotify no longer has still comes as
     * one of those keys, null (Spotify: "An item can also be null … Skip
     * those items"), and an entry that is null itself says nothing either
     * way; anything else (a string, an object without those keys) is a shape
     * this code doesn't know.
     */
    public static function entriesUnreadable(array $entries): bool
    {
        $seen = false;
        foreach ($entries as $entry) {
            if ($entry === null) {
                continue;
            }
            foreach (['item', 'track'] as $key) {
                if (is_array($entry) && array_key_exists($key, $entry) && ($entry[$key] === null || is_array($entry[$key]))) {
                    return false;
                }
            }
            $seen = true;
        }

        return $seen;
    }

    /**
     * Whether this server has Spotify app credentials at all.
     */
    public function configured(): bool
    {
        return ! empty(config('services.spotify.client_id')) && ! empty(config('services.spotify.client_secret'));
    }

    /**
     * What to say when the server's own keys got no token (a failure of
     * 'keys'): missing keys, or Spotify turned the keys down (the log has
     * Spotify's reason).
     */
    public function keysProblem(): string
    {
        return $this->configured()
            ? 'Spotify rejected this server\'s credentials (see the log). Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.'
            : 'Spotify is not set up on this server yet: add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET to its environment.';
    }

    /**
     * Valid (refreshed-if-needed) access token for the user, or null.
     * $failure says why a stored token couldn't be refreshed: 'refused' when
     * Spotify won't refresh it (access taken back under the Spotify
     * account's Apps, or no refresh token kept), so only connecting again
     * helps; 'keys' when the server's own keys are missing or Spotify
     * refused them, so only setting them right does; 'busy' when it asked
     * for fewer requests (429); 'failed' when it couldn't just then
     * (unreachable, a 5xx, an answer without a token). Null otherwise, also
     * when no token is stored.
     */
    public function userToken(User $user, ?string &$failure = null): ?string
    {
        $failure = null;
        $stored = $user->spotifyToken;
        if ($stored === null) {
            return null;
        }

        if ($stored->expires_at === null || $stored->expires_at->lt(now()->addSeconds(60))) {
            $stored = $this->refreshAccessToken($stored, $failure);
        }

        return $stored?->access_token ?: null;
    }

    /**
     * App-level client-credentials token (public playlist imports), or null.
     * $failure says why there is none, as for userToken: 'keys', 'busy' or
     * 'failed' ('refused' only if Spotify answered invalid_grant, which it
     * sends for a refresh token, not for this grant).
     */
    public function clientToken(?string &$failure = null): ?string
    {
        $failure = null;
        $data = $this->accountsPost(['grant_type' => 'client_credentials'], $status, $error);
        if (! empty($data['access_token'])) {
            return $data['access_token'];
        }
        $failure = $this->tokenFailure($status, $error);

        return null;
    }

    /**
     * The user's OAuth token if connected, else a client-credentials token;
     * $failure says why there is neither (clientToken's).
     */
    public function anyToken(User $user, ?string &$failure = null): ?string
    {
        $failure = null;

        return $this->userToken($user) ?? $this->clientToken($failure);
    }

    /**
     * A request to Spotify's token endpoint; null on any failure. $status
     * gets the HTTP status (0 when Spotify couldn't be reached), $error the
     * OAuth error Spotify named (invalid_grant, invalid_client, ...), or ''.
     */
    public function accountsPost(array $form, ?int &$status = null, ?string &$error = null): ?array
    {
        $status = null;
        $error = '';
        if (! $this->configured()) {
            return null;
        }

        $grant = (string) ($form['grant_type'] ?? '');

        try {
            $response = Http::asForm()
                ->withBasicAuth(
                    (string) config('services.spotify.client_id'),
                    (string) config('services.spotify.client_secret'),
                )
                ->timeout(15)
                ->post(self::ACCOUNTS_URL, $form);
        } catch (ConnectionException $e) {
            $status = 0;
            Log::warning('Spotify token request could not reach accounts.spotify.com', ['grant' => $grant, 'error' => $e->getMessage()]);

            return null;
        }

        $status = $response->status();
        if (! $response->successful()) {
            $named = $response->json('error');
            $error = is_string($named) ? $named : '';
            // Spotify's body says why (invalid_client, invalid_grant, ...), which
            // is the one thing an operator needs when this fails in production.
            Log::warning('Spotify token request rejected', [
                'grant' => $grant,
                'status' => $response->status(),
                'body' => mb_substr($response->body(), 0, 300),
            ]);

            return null;
        }

        return $response->json();
    }

    /**
     * GET; null on any other failure (connection error or non-2xx). $status
     * gets the HTTP status (0 when Spotify couldn't be reached). A 429, or a
     * read of an endpoint waiting one out, throws SpotifyRateLimited (see
     * send()).
     */
    public function get(string $url, string $token, array $query = [], ?int &$status = null): ?array
    {
        $response = $this->send($url, $token, $query, $status);

        return $response?->successful() ? $response->json() : null;
    }

    /**
     * GET for paged reads, as get(), but a failure other than a 429 is
     * logged with Spotify's answer. A 429 throws SpotifyRateLimited, so a
     * long import can wait and go on instead of silently dropping a page.
     * $status gets the HTTP status (0 when Spotify couldn't be reached).
     */
    public function getPage(string $url, string $token, array $query = [], ?int &$status = null): ?array
    {
        $response = $this->send($url, $token, $query, $status);
        if ($response === null) {
            return null;
        }

        if (! $response->successful()) {
            // Spotify's status and body say why (a removed endpoint, an
            // account its Personal tier turns away, a playlist it withholds)
            Log::warning('Spotify request failed', [
                'path' => (string) parse_url($url, PHP_URL_PATH),
                'status' => $response->status(),
                'body' => mb_substr($response->body(), 0, 300),
            ]);

            return null;
        }

        return $response->json();
    }

    /**
     * The endpoint a Web API URL reads, with the ids taken out
     * (/playlists/{id}/items): what a 429 pauses (send()).
     */
    public static function endpoint(string $url): string
    {
        $path = (string) preg_replace('#^/v1(?=/|$)#', '', (string) parse_url($url, PHP_URL_PATH));

        return (string) preg_replace('#/(users|playlists|albums|artists|tracks|shows|episodes)/[^/]+#', '/$1/{id}', $path);
    }

    /**
     * A GET to the Web API; null when Spotify couldn't be reached ($status
     * stays 0). A 429 throws SpotifyRateLimited, and so does any read of the
     * same endpoint (endpoint()) until its Retry-After has passed, whoever
     * asks, without a request: Spotify asks apps to wait that long, and
     * when the app's quota is used up ("reason": "QUOTA_EXCEEDED", a wait
     * that can run to hours) to stop sending the requests it refuses and
     * not retry them on their own (developer.spotify.com, Rate limits). It
     * counts the quota by groups of endpoints it doesn't name, so only the
     * endpoint that answered waits: a library import that used up the
     * playlists' quota doesn't keep "Continue with Spotify" from reading
     * whose account it is.
     */
    private function send(string $url, string $token, array $query, ?int &$status): ?Response
    {
        $status = 0;
        $key = 'spotify-wait:'.self::endpoint($url);
        $waiting = Cache::get($key);
        if (is_array($waiting) && ($left = (int) ($waiting['until'] ?? 0) - now()->getTimestamp()) > 0) {
            throw new SpotifyRateLimited($left, (bool) ($waiting['quota'] ?? false));
        }

        try {
            $response = Http::withToken($token)->timeout(15)->get($url, $query);
        } catch (ConnectionException) {
            return null;
        }
        $status = $response->status();
        if ($status !== 429) {
            return $response;
        }

        // Retry-After is in seconds. None (or not a number): half a minute.
        // At most a day, so a wrong value can't stop the reads for longer.
        $quota = $response->json('error.reason') === 'QUOTA_EXCEEDED';
        $wait = (int) $response->header('Retry-After');
        $wait = $wait > 0 ? min($wait, self::LONGEST_WAIT) : 30;
        Cache::put($key, ['until' => now()->getTimestamp() + $wait, 'quota' => $quota], $wait);
        if ($quota) {
            Log::warning('Spotify says this app\'s quota is used up', ['endpoint' => self::endpoint($url), 'retry_after' => $wait]);
        }

        throw new SpotifyRateLimited($wait, $quota);
    }

    /**
     * Refresh an expired token via the refresh_token grant and persist it.
     * Keeps the old refresh_token when Spotify doesn't return a new one.
     * $failure: why it couldn't (see userToken).
     */
    private function refreshAccessToken(SpotifyToken $stored, ?string &$failure = null): ?SpotifyToken
    {
        $failure = null;
        if (empty($stored->refresh_token)) {
            $failure = 'refused';

            return null;
        }

        $data = $this->accountsPost([
            'grant_type' => 'refresh_token',
            'refresh_token' => $stored->refresh_token,
        ], $status, $error);

        if (! empty($data['access_token'])) {
            $stored->access_token = $data['access_token'];
            $stored->expires_at = now()->addSeconds((int) ($data['expires_in'] ?? 3600));
            if (! empty($data['refresh_token'])) {
                $stored->refresh_token = $data['refresh_token'];
            }
            $stored->save();

            return $stored;
        }

        $failure = $this->tokenFailure($status, $error);

        return null;
    }

    /**
     * Why Spotify's token endpoint gave no token, from accountsPost's $status
     * and $error: 'keys' when the server has no keys to ask with, or Spotify
     * refused them (invalid_client, with a 400 or a 401, or
     * unauthorized_client: keys it won't let ask this way; the log names
     * which); 'refused' when Spotify won't take the grant again
     * (invalid_grant: a refresh token it won't refresh); 'busy' for a 429;
     * 'failed' for anything else, which may pass: Spotify unreachable or
     * failing, or an answer without a token.
     */
    private function tokenFailure(?int $status, string $error): string
    {
        if (! $this->configured() || $error === 'invalid_client' || $error === 'unauthorized_client') {
            return 'keys';
        }

        return $error === 'invalid_grant' ? 'refused' : ($status === 429 ? 'busy' : 'failed');
    }
}

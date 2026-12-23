<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\SpotifyApi;
use App\Support\SpotifyRateLimited;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Spotify integration: OAuth (per-user tokens), Web Playback SDK token,
 * connection status, and playlist import. Mirrors the legacy spotify.php
 * action-based contract (GET: login/callback/token/status/logout/playlists,
 * POST: import_url/playlist_tracks) with identical JSON shapes. Token and
 * HTTP plumbing lives in SpotifyApi, shared with the whole-library importer
 * (SpotifyLibraryController).
 *
 * The same OAuth flow also powers "Continue with Spotify" on the login page:
 * the callback then signs the visitor in (creating the account on first use)
 * instead of attaching a token to an existing session.
 */
class SpotifyController extends Controller
{
    public const SCOPES = 'streaming user-read-email user-read-private playlist-read-private playlist-read-collaborative user-library-read';

    public function __construct(private SpotifyApi $spotify) {}

    public function handleGet(Request $request): JsonResponse|RedirectResponse
    {
        $action = (string) $request->query('action', '');

        // The callback must work for guests: "Continue with Spotify" lands
        // here before there is a session user. Every other action is per-user.
        $user = $request->user();
        if ($action !== 'callback' && ($user === null || ! $user->hasVerifiedEmail())) {
            return response()->json(['error' => 'Not authenticated'], 401);
        }

        return match ($action) {
            'login' => $this->login($request),
            'callback' => $this->callback($request),
            'token' => $this->token($request),
            'status' => $this->status($request),
            'playlists' => $this->playlists($request),
            default => response()->json(['error' => 'Unknown action']),
        };
    }

    public function handlePost(Request $request): JsonResponse
    {
        return match ($request->input('action', '')) {
            // Disconnecting changes something, so it is a POST: as a GET, any
            // image or link pointing at it would disconnect whoever opened it.
            'logout' => $this->logout($request),
            'import_url' => $this->importUrl($request),
            'playlist_tracks' => $this->playlistTracks($request),
            default => response()->json(['error' => 'Unknown action']),
        };
    }

    // ============================================================
    // ROUTE: /auth/spotify — "Continue with Spotify" (guests)
    // ============================================================
    public function redirectToLogin(Request $request): RedirectResponse
    {
        if (! $this->configured()) {
            return redirect()->route('login')->withErrors(['spotify' => 'Spotify sign-in is not set up on this server yet.']);
        }

        return redirect()->away($this->authorizeUrl($request, 'login'));
    }

    // ============================================================
    // ROUTE: LOGIN — start the connect flow from Settings
    // ============================================================
    private function login(Request $request): JsonResponse
    {
        if (! $this->configured()) {
            return response()->json(['error' => 'Spotify sign-in isn\'t set up on this server.']);
        }

        return response()->json(['authUrl' => $this->authorizeUrl($request, 'connect')]);
    }

    private function configured(): bool
    {
        return ! empty(config('services.spotify.client_id')) && ! empty(config('services.spotify.redirect_uri'));
    }

    /**
     * Spotify consent URL. The random state guards the callback against CSRF;
     * the flow ("login" or "connect") tells the callback what to do with the
     * token it gets back.
     */
    private function authorizeUrl(Request $request, string $flow): string
    {
        $state = Str::random(32);
        $request->session()->put('spotify_state', $state);
        $request->session()->put('spotify_flow', $flow);

        return 'https://accounts.spotify.com/authorize?'.http_build_query([
            'client_id' => config('services.spotify.client_id'),
            'response_type' => 'code',
            'redirect_uri' => config('services.spotify.redirect_uri'),
            'scope' => self::SCOPES,
            'state' => $state,
        ]);
    }

    // ============================================================
    // ROUTE: CALLBACK — handle OAuth redirect from Spotify
    // ============================================================
    private function callback(Request $request): RedirectResponse
    {
        $flow = (string) $request->session()->pull('spotify_flow', 'connect');
        $failed = $flow === 'login'
            ? redirect()->route('login')->withErrors(['spotify' => 'Spotify sign-in did not complete. Please try again.'])
            : redirect('/?spotify=error');

        $code = (string) $request->query('code', '');
        $error = (string) $request->query('error', '');
        $state = (string) $request->query('state', '');

        // Verify the CSRF state parameter set when the flow started.
        $expected = (string) $request->session()->pull('spotify_state', '');
        if ($error !== '' || $code === '' || $state === '' || $expected === '' || ! hash_equals($expected, $state)) {
            return $failed;
        }

        $data = $this->spotify->accountsPost([
            'grant_type' => 'authorization_code',
            'code' => $code,
            'redirect_uri' => config('services.spotify.redirect_uri'),
        ]);
        if (empty($data['access_token'])) {
            return $failed;
        }

        $profile = $this->spotify->get(SpotifyApi::API_URL.'/me', $data['access_token']);
        $spotifyUserId = is_array($profile) ? trim((string) ($profile['id'] ?? '')) : '';

        $user = $request->user();
        if ($flow === 'login') {
            if ($spotifyUserId === '') {
                return $failed;
            }
            $user = User::query()->where('spotify_user_id', $spotifyUserId)->first()
                ?? $this->createSpotifyUser($spotifyUserId, $profile);
            Auth::login($user, remember: true);
            $request->session()->regenerate();
        } elseif ($user === null) {
            return $failed;
        }

        // Link the Spotify account to this user so "Continue with Spotify"
        // lands here next time — unless another account already holds it
        // (connecting the same Spotify twice must not hijack the first).
        if ($spotifyUserId !== '' && $user->spotify_user_id !== $spotifyUserId) {
            $claimed = User::query()->where('spotify_user_id', $spotifyUserId)->whereKeyNot($user->getKey())->exists();
            if (! $claimed) {
                $user->forceFill(['spotify_user_id' => $spotifyUserId])->save();
            }
        }

        $user->spotifyToken()->updateOrCreate([], [
            'access_token' => $data['access_token'],
            'refresh_token' => $data['refresh_token'] ?? '',
            'expires_at' => now()->addSeconds((int) ($data['expires_in'] ?? 3600)),
        ]);

        return redirect($flow === 'login' ? '/?spotify=signed-in' : '/?spotify=connected');
    }

    /**
     * Account for a first-time "Continue with Spotify" sign-in. Spotify's
     * email claim is unverified, so it is not stored (that would let anyone
     * claim an address); like a member-number account, an email can be
     * attached and verified later in Settings.
     */
    private function createSpotifyUser(string $spotifyUserId, array $profile): User
    {
        $name = trim((string) ($profile['display_name'] ?? ''));

        return User::create([
            'name' => $name !== '' ? mb_substr($name, 0, 100) : 'Spotify listener',
            'password' => Str::random(40),
            'spotify_user_id' => $spotifyUserId,
        ]);
    }

    // ============================================================
    // ROUTE: TOKEN — return access token for Web Playback SDK
    // ============================================================
    private function token(Request $request): JsonResponse
    {
        $token = $this->spotify->userToken($request->user());
        if ($token !== null) {
            return response()->json(['access_token' => $token]);
        }

        return response()->json(['error' => 'Not authenticated'], 401);
    }

    // ============================================================
    // ROUTE: STATUS — check connection + user info
    // ============================================================
    private function status(Request $request): JsonResponse
    {
        if (empty(config('services.spotify.client_id'))) {
            return response()->json(['configured' => false, 'connected' => false]);
        }

        $token = $this->spotify->userToken($request->user());
        if ($token === null) {
            return response()->json(['configured' => true, 'connected' => false]);
        }

        $user = $this->spotify->get('https://api.spotify.com/v1/me', $token);
        if ($user) {
            return response()->json([
                'configured' => true,
                'connected' => true,
                'user' => [
                    'name' => $user['display_name'] ?? '',
                    'image' => $user['images'][0]['url'] ?? '',
                    'premium' => ($user['product'] ?? '') === 'premium',
                ],
            ]);
        }

        return response()->json(['configured' => true, 'connected' => false]);
    }

    // ============================================================
    // ROUTE: LOGOUT — clear the user's tokens
    // ============================================================
    private function logout(Request $request): JsonResponse
    {
        $request->user()->spotifyToken()->delete();

        return response()->json(['success' => true]);
    }

    // ============================================================
    // ROUTE: PLAYLISTS — get user's playlists (OAuth required)
    // ============================================================
    private function playlists(Request $request): JsonResponse
    {
        $token = $this->spotify->userToken($request->user());
        if ($token === null) {
            return response()->json(['success' => false, 'error' => 'Not connected']);
        }

        $playlists = [];
        $offset = 0;
        do {
            $data = $this->spotify->get('https://api.spotify.com/v1/me/playlists', $token, [
                'offset' => $offset,
                'limit' => 50,
            ]);
            if (! $data || empty($data['items'])) {
                break;
            }
            foreach ($data['items'] as $pl) {
                // Spotify-made playlists (owner "spotify", e.g. Discover Weekly)
                // aren't offered: Spotify withholds their songs from apps on its
                // Personal tier, as the library import's plan leaves them out
                if (! is_array($pl) || empty($pl['id']) || ($pl['owner']['id'] ?? '') === 'spotify') {
                    continue;
                }
                $playlists[] = [
                    'id' => (string) $pl['id'],
                    'name' => (string) ($pl['name'] ?? ''),
                    'image' => $pl['images'][0]['url'] ?? '',
                    'tracks' => SpotifyApi::itemCount($pl) ?? 0,
                    'owner' => $pl['owner']['display_name'] ?? '',
                ];
            }
            $offset += 50;
        } while (! empty($data['next']));

        return response()->json(['success' => true, 'playlists' => $playlists]);
    }

    // ============================================================
    // ROUTE: IMPORT_URL — import from public playlist URL (no OAuth needed)
    // ============================================================
    private function importUrl(Request $request): JsonResponse
    {
        $url = (string) $request->input('url', '');
        $playlistId = $this->extractPlaylistId($url);
        if ($playlistId === '') {
            return response()->json(['success' => false, 'error' => 'Invalid Spotify playlist URL']);
        }

        $token = $this->spotify->anyToken($request->user());
        if ($token === null) {
            return response()->json(['success' => false, 'error' => 'Spotify not configured']);
        }

        // Only fields whose names Spotify's February 2026 changes left alone:
        // the count comes with the songs (fetchPlaylistTracks)
        try {
            $info = $this->spotify->getPage(SpotifyApi::API_URL.'/playlists/'.rawurlencode($playlistId), $token, [
                'fields' => 'name,images,owner.id',
            ]);
        } catch (SpotifyRateLimited $e) {
            return response()->json([
                'success' => false,
                'error' => "Spotify is busy right now. Try again in {$e->retryAfter} seconds.",
                'retry_after' => $e->retryAfter,
            ]);
        }
        if (! $info) {
            return response()->json(['success' => false, 'error' => 'Could not fetch playlist — is it public?']);
        }
        // Spotify keeps the songs of its own playlists from apps on its
        // Personal tier (their items answer 404): say so without asking
        if (($info['owner']['id'] ?? '') === 'spotify') {
            return response()->json([
                'success' => false,
                'error' => 'Spotify doesn’t let apps read the songs in its own playlists (like Discover Weekly). Paste the songs as a list instead.',
            ]);
        }

        ['songs' => $songs, 'complete' => $complete, 'retryAfter' => $retryAfter, 'total' => $listed] = $this->fetchPlaylistTracks($playlistId, $token);
        $playlistTotal = $listed ?? count($songs);

        // Spotify was busy or unreachable before any songs came back: that's
        // "try again", not a verdict on the playlist.
        if (! $complete && $songs === []) {
            return response()->json([
                'success' => false,
                'error' => $retryAfter > 0
                    ? "Spotify is busy right now. Try again in {$retryAfter} seconds."
                    : 'Couldn’t read this playlist’s songs from Spotify. Try again in a minute, or paste the songs as a list.',
                'retry_after' => $retryAfter,
            ]);
        }

        // A playlist Spotify can show can still come back with none of its
        // songs (withheld, or none of them playable): say that, not "0 songs"
        if ($songs === [] && $playlistTotal > 0) {
            return response()->json([
                'success' => false,
                'error' => 'Spotify didn’t share this playlist’s songs with this app. Paste the songs as a list instead.',
            ]);
        }

        return response()->json([
            'success' => true,
            'name' => $info['name'] ?? 'Untitled',
            'image' => $info['images'][0]['url'] ?? '',
            'songs' => $songs,
            'total' => count($songs),
            'playlistTotal' => max($playlistTotal, count($songs)),
            'incomplete' => ! $complete,
        ]);
    }

    // ============================================================
    // ROUTE: PLAYLIST_TRACKS — get tracks from a specific playlist
    // ============================================================
    private function playlistTracks(Request $request): JsonResponse
    {
        $playlistId = $request->input('playlist_id', '');
        if (! is_string($playlistId) || $playlistId === '') {
            return response()->json(['success' => false, 'error' => 'No playlist ID']);
        }
        // It goes into the request's path, as in the library import
        if (preg_match('/^[A-Za-z0-9]{1,64}$/', $playlistId) !== 1) {
            return response()->json(['success' => false, 'error' => 'Invalid playlist ID']);
        }

        $token = $this->spotify->anyToken($request->user());
        if ($token === null) {
            return response()->json(['success' => false, 'error' => 'Not authenticated']);
        }

        ['songs' => $songs, 'complete' => $complete, 'retryAfter' => $retryAfter, 'total' => $listed] = $this->fetchPlaylistTracks($playlistId, $token);
        // Nothing read: say why rather than show an empty list
        if ($songs === [] && ! $complete) {
            return response()->json([
                'success' => false,
                'error' => $retryAfter > 0
                    ? "Spotify is busy right now. Try again in {$retryAfter} seconds."
                    : 'Couldn’t read this playlist’s songs from Spotify.',
                'retry_after' => $retryAfter,
            ]);
        }
        if ($songs === [] && ($listed ?? 0) > 0) {
            return response()->json(['success' => false, 'error' => 'Spotify didn’t share this playlist’s songs with this app.']);
        }

        return response()->json(['success' => true, 'songs' => $songs]);
    }

    // ============================================================
    // IMPORT HELPERS
    // ============================================================

    private function extractPlaylistId(string $url): string
    {
        if (preg_match('/playlist\/([a-zA-Z0-9]+)/', $url, $m)) {
            return $m[1];
        }

        return '';
    }

    /**
     * Page through a playlist's songs (100/page, SpotifyApi::playlistItemsUrl),
     * preferring covers >= 300px. Local files, podcast episodes and songs
     * Spotify no longer has stay behind (SpotifyApi::entryTrack). `complete`
     * is false when a page failed (rate limit, error, timeout) rather than the
     * list ending, or the first page wasn't a list of songs; `retryAfter` is
     * Spotify's wait, if it gave one; `total` is how many entries Spotify
     * says the playlist has (null if it didn't say).
     *
     * @return array{songs: array<int, array<string, mixed>>, complete: bool, retryAfter: int, total: int|null}
     */
    private function fetchPlaylistTracks(string $playlistId, string $token): array
    {
        $songs = [];
        $offset = 0;
        $complete = true;
        $retryAfter = 0;
        $total = null;

        do {
            try {
                $data = $this->spotify->getPage(SpotifyApi::playlistItemsUrl($playlistId), $token, [
                    'offset' => $offset,
                    'limit' => 100,
                ]);
            } catch (SpotifyRateLimited $e) {
                $data = null;
                $retryAfter = $e->retryAfter;
            }
            // A failed page (429, 5xx, timeout) is not the end of the list.
            if ($data === null) {
                $complete = false;
                break;
            }
            if ($offset === 0 && is_numeric($data['total'] ?? null)) {
                $total = (int) $data['total'];
            }
            if (empty($data['items']) || ! is_array($data['items'])) {
                break;
            }
            // Entries none of which carries a song: a shape this code doesn't
            // read. Not "an empty playlist".
            if ($offset === 0 && ! SpotifyApi::entriesCarrySongs($data['items'])) {
                Log::warning('Spotify sent no songs for a linked playlist', ['entries' => count($data['items']), 'total' => $total]);
                $complete = false;
                break;
            }

            foreach ($data['items'] as $item) {
                $t = SpotifyApi::entryTrack($item);
                if ($t === null || trim((string) ($t['name'] ?? '')) === '') {
                    continue;
                }

                $artists = array_values(array_filter(array_map(
                    fn ($a) => is_array($a) ? trim((string) ($a['name'] ?? '')) : '',
                    is_array($t['artists'] ?? null) ? $t['artists'] : [],
                )));
                $images = is_array($t['album']['images'] ?? null) ? array_values(array_filter($t['album']['images'], 'is_array')) : [];
                $cover = '';
                foreach ($images as $img) {
                    if (($img['width'] ?? 0) >= 300) {
                        $cover = (string) ($img['url'] ?? '');
                        break;
                    }
                }
                if (! $cover && $images !== []) {
                    $cover = (string) ($images[0]['url'] ?? '');
                }

                $songs[] = [
                    'title' => $t['name'],
                    'artist' => implode(', ', $artists),
                    'album' => $t['album']['name'] ?? '',
                    'cover' => $cover,
                    'spotify_id' => $t['id'] ?? '',
                    'duration_ms' => $t['duration_ms'] ?? 0,
                ];
            }
            $offset += 100;
        } while (! empty($data['next']));

        return ['songs' => $songs, 'complete' => $complete, 'retryAfter' => $retryAfter, 'total' => $total];
    }
}

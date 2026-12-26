<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\SpotifyApi;
use App\Support\SpotifyConnectionEnded;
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
    // streaming, user-read-email and user-read-private for the Web Playback
    // SDK; user-modify-playback-state for starting a track on its device
    // (PUT /v1/me/player/play, spotify-playback.js). A link made before the
    // app asked for that last one lacks it until it is made again: Spotify
    // turns that page's play requests down, and the page says to connect
    // again.
    public const SCOPES = 'streaming user-read-email user-read-private user-modify-playback-state playlist-read-private playlist-read-collaborative user-library-read';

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

        try {
            return match ($action) {
                'login' => $this->login($request),
                'callback' => $this->callback($request),
                'token' => $this->token($request),
                'status' => $this->status($request),
                'playlists' => $this->playlists($request),
                default => response()->json(['error' => 'Unknown action']),
            };
        } catch (SpotifyConnectionEnded $e) {
            return self::ended($e);
        }
    }

    public function handlePost(Request $request): JsonResponse
    {
        try {
            return match ($request->input('action', '')) {
                // Disconnecting changes something, so it is a POST: as a GET,
                // any image or link pointing at it would disconnect whoever
                // opened it.
                'logout' => $this->logout($request),
                'import_url' => $this->importUrl($request),
                'playlist_tracks' => $this->playlistTracks($request),
                default => response()->json(['error' => 'Unknown action']),
            };
        } catch (SpotifyConnectionEnded $e) {
            return self::ended($e);
        }
    }

    /**
     * A read whose token Spotify turned down and then wouldn't refresh: the
     * connection has ended (SpotifyApi::send()), said as a read's failure,
     * as "Your playlists" says one with no token to read with.
     */
    private static function ended(SpotifyConnectionEnded $e): JsonResponse
    {
        return response()->json(['success' => false, 'error' => $e->getMessage(), 'refused' => true, 'ended' => true]);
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

        try {
            $profile = $this->spotify->get(SpotifyApi::API_URL.'/me', $data['access_token'], [], $profileStatus);
        } catch (SpotifyRateLimited $e) {
            // Spotify asked for fewer requests, or this app's quota is used
            // up: whose account this is can't be read until then, so it says
            // when to try again rather than just "try again"
            return $flow === 'login'
                ? redirect()->route('login')->withErrors(['spotify' => 'Spotify sign-in did not complete. '.$e->getMessage()])
                : redirect('/')->with('status', 'Spotify didn’t connect. '.$e->getMessage());
        }
        $spotifyUserId = is_array($profile) ? trim((string) ($profile['id'] ?? '')) : '';
        $accountId = is_array($profile) ? self::accountIdOf($profile) : '';

        $user = $request->user();
        if ($flow === 'login') {
            if ($spotifyUserId === '') {
                // A 403 is Spotify turning the account away (see below):
                // trying again can't help, so the sign-in page says why
                if ($profileStatus === 403) {
                    return redirect()->route('login')->withErrors(['spotify' => 'Spotify turned this account away: this server’s Spotify app works only for the accounts its owner has added.']);
                }

                return $failed;
            }
            $user = self::linkedUser($spotifyUserId, $accountId)
                ?? $this->createSpotifyUser($spotifyUserId, $accountId, $profile);
            Auth::login($user, remember: true);
            $request->session()->regenerate();
        } elseif ($user === null) {
            return $failed;
        } elseif ($spotifyUserId === '') {
            // A token, but not the account behind it. A 403 is Spotify turning
            // the account away: on its Personal tier, an app works only for the
            // accounts its owner adds, and every request for another is
            // refused. Not linked, then: a link from before goes too (an
            // account taken off the list), so pages stop trying Spotify for it.
            if ($profileStatus === 403) {
                $user->spotifyToken()->delete();

                return redirect('/?spotify=not-allowed');
            }

            return $failed;
        }

        // Link the Spotify account to this user so "Continue with Spotify"
        // lands here next time — unless another account already holds it
        // (connecting the same Spotify twice must not hijack the first).
        self::link($user, $spotifyUserId, $accountId);

        $user->spotifyToken()->updateOrCreate([], [
            'access_token' => $data['access_token'],
            'refresh_token' => $data['refresh_token'] ?? '',
            'expires_at' => now()->addSeconds((int) ($data['expires_in'] ?? 3600)),
        ]);
        // A new connection: what was learned about the last one goes. One
        // whose Spotify account another account here signs in with is a
        // link for playing through Spotify, though not a sign-in
        $user->forgetSpotifyLink();
        if (! $user->signsInWithSpotify()) {
            $user->rememberSpotifyAccount($spotifyUserId);
        }

        return redirect($flow === 'login' ? '/?spotify=signed-in' : '/?spotify=connected');
    }

    /**
     * /v1/me's account_id: the id Spotify says never changes, and to link
     * accounts by rather than the user id (developer.spotify.com, Spotify
     * URIs and IDs). '' when Spotify gives none, or one this server can't
     * keep.
     */
    private static function accountIdOf(array $profile): string
    {
        $id = $profile['account_id'] ?? null;
        $id = is_string($id) ? trim($id) : '';

        return mb_strlen($id) <= 64 ? $id : '';
    }

    /**
     * The account "Continue with Spotify" signs in to for this Spotify
     * account: the one linked by its account id, else one linked by its user
     * id before the server kept account ids (link() keeps it from then on).
     * One linked by another account id is another Spotify account's,
     * whatever its user id. With no account id from Spotify, the user id
     * decides, as before.
     */
    private static function linkedUser(string $spotifyUserId, string $accountId): ?User
    {
        if ($accountId !== '') {
            $user = User::query()->where('spotify_account_id', $accountId)->first();
            if ($user !== null) {
                return $user;
            }
        }
        $user = $spotifyUserId === '' ? null : User::query()->where('spotify_user_id', $spotifyUserId)->first();

        return $user !== null && ($accountId === '' || blank($user->spotify_account_id)) ? $user : null;
    }

    /** Links the Spotify account to the user, unless another account here holds it */
    private static function link(User $user, string $spotifyUserId, string $accountId): void
    {
        $holder = self::linkedUser($spotifyUserId, $accountId);
        if ($holder !== null && ! $holder->is($user)) {
            return;
        }
        $user->forceFill(self::linkIds($user, $spotifyUserId, $accountId));
        if ($user->isDirty()) {
            $user->save();
        }
    }

    /**
     * The ids to link a Spotify account by: both, but not a user id another
     * account still holds (one whose Spotify account has another account id).
     *
     * @return array{spotify_account_id?: string, spotify_user_id?: string}
     */
    private static function linkIds(?User $user, string $spotifyUserId, string $accountId): array
    {
        $ids = $accountId === '' ? [] : ['spotify_account_id' => $accountId];
        $held = $spotifyUserId === '' || User::query()->where('spotify_user_id', $spotifyUserId)
            ->when($user !== null, fn ($query) => $query->whereKeyNot($user->getKey()))->exists();
        if (! $held) {
            $ids['spotify_user_id'] = $spotifyUserId;
        }

        return $ids;
    }

    /**
     * Account for a first-time "Continue with Spotify" sign-in. Spotify's
     * email claim is unverified, so it is not stored (that would let anyone
     * claim an address); like a member-number account, an email can be
     * attached and verified later in Settings.
     */
    private function createSpotifyUser(string $spotifyUserId, string $accountId, array $profile): User
    {
        $name = trim((string) ($profile['display_name'] ?? ''));

        return User::create([
            'name' => $name !== '' ? mb_substr($name, 0, 100) : 'Spotify listener',
            'password' => Str::random(40),
        ] + self::linkIds(null, $spotifyUserId, $accountId));
    }

    // ============================================================
    // ROUTE: TOKEN — return access token for Web Playback SDK
    // ============================================================
    private function token(Request $request): JsonResponse
    {
        $token = $this->spotify->userToken($request->user(), $failure);
        if ($token !== null) {
            return response()->json(['access_token' => $token]);
        }

        // The connection just ended (Spotify won't refresh the token): the
        // page says so when a Spotify song next starts
        return response()->json(['error' => 'Not authenticated'] + ($failure === 'refused' ? ['ended' => true] : []), 401);
    }

    // ============================================================
    // ROUTE: STATUS — check connection + user info
    // ============================================================
    private function status(Request $request): JsonResponse
    {
        if (empty(config('services.spotify.client_id'))) {
            return response()->json(['configured' => false, 'connected' => false]);
        }

        $user = $request->user();
        $token = $this->spotify->userToken($user, $failure);
        if ($token === null) {
            // Spotify won't refresh its token any more: the connection has
            // ended (SpotifyApi::userToken drops it), and Settings says so
            // beside Connect. A link the server doesn't know stays unknown:
            // Spotify asked for fewer requests, so its pages ask again in an
            // hour; Spotify couldn't just then (unreachable, a 5xx), or the
            // server's keys are missing or refused (which can be put right
            // at any time): the next page asks again.
            if ($failure === 'refused') {
                return response()->json(['configured' => true, 'connected' => false,
                    'note' => SpotifyApi::ENDED.' Connect again to use Spotify here.']);
            }
            if ($failure === 'busy' && $user->spotifyLinkUnknown()) {
                $user->noteAskSpotifyLater(60);
            }

            return response()->json(['configured' => true, 'connected' => false]);
        }

        try {
            $profile = $this->spotify->get(SpotifyApi::API_URL.'/me', $token, [], $profileStatus);
        } catch (SpotifyRateLimited $e) {
            // Spotify asked for fewer requests, or this app's quota is used
            // up: the connection is there (a token Spotify gave or
            // refreshed), only its account can't be read now. Said as that,
            // not as "not connected", which offers to connect for nothing. A
            // link not known stays unknown, and its pages ask again in an hour.
            if ($user->spotifyLinkUnknown()) {
                $user->noteAskSpotifyLater(60);
            }

            return response()->json([
                'configured' => true,
                'connected' => true,
                'linked' => $user->hasLinkedSpotify(),
                'user' => ['name' => '', 'image' => '', 'premium' => false],
                'note' => $e->getMessage(),
            ]);
        } catch (SpotifyConnectionEnded) {
            // Spotify turned the token down, and then wouldn't refresh it
            return response()->json(['configured' => true, 'connected' => false,
                'note' => SpotifyApi::ENDED.' Connect again to use Spotify here.']);
        }
        if ($profile) {
            $this->learnSpotifyAccount($user, $profile);

            return response()->json([
                'configured' => true,
                'connected' => true,
                // Playing through Spotify is for a connection whose Spotify
                // account is known (User::hasLinkedSpotify): just learned, if
                // it wasn't. Only one Spotify turned away isn't a link.
                'linked' => $user->hasLinkedSpotify(),
                'user' => [
                    'name' => $profile['display_name'] ?? '',
                    'image' => $profile['images'][0]['url'] ?? '',
                    'premium' => ($profile['product'] ?? '') === 'premium',
                ],
            ]);
        }

        if ($user->spotifyLinkUnknown()) {
            if ($profileStatus === 403) {
                // Spotify turned the account away (its Personal tier serves
                // only the accounts the app's owner added): for a day it is
                // taken as no link, and its page stops asking
                $user->noteSpotifyNotLinked(1);
            } elseif ($profileStatus === 401) {
                // Spotify refused the token: the link stays unknown, and its
                // pages ask again in an hour
                $user->noteAskSpotifyLater(60);
            }
        }

        return response()->json(['configured' => true, 'connected' => false]);
    }

    /**
     * A connection whose Spotify account isn't known here (made before
     * users.spotify_user_id existed, or one whose Spotify account another
     * account here signs in with) learns it when Spotify says: a link for
     * playing through Spotify, never a sign-in (User::rememberSpotifyAccount).
     */
    private function learnSpotifyAccount(User $user, array $profile): void
    {
        $spotifyUserId = trim((string) ($profile['id'] ?? ''));
        if ($spotifyUserId !== '' && ! $user->signsInWithSpotify()) {
            $user->rememberSpotifyAccount($spotifyUserId);
        }
    }

    // ============================================================
    // ROUTE: LOGOUT — clear the user's tokens
    // ============================================================
    private function logout(Request $request): JsonResponse
    {
        $request->user()->spotifyToken()->delete();
        $request->user()->forgetSpotifyLink();

        return response()->json(['success' => true]);
    }

    // ============================================================
    // ROUTE: PLAYLISTS — get user's playlists (OAuth required)
    // ============================================================
    private function playlists(Request $request): JsonResponse
    {
        $token = $this->spotify->userToken($request->user(), $failure);
        if ($token === null) {
            // No connection, or one Spotify won't refresh: connecting again
            // helps. The server's keys missing or refused: only setting them
            // right does, which the page says in the server's words (keys).
            // Spotify failing or busy just then: trying again does.
            if ($failure === 'refused') {
                return self::ended(new SpotifyConnectionEnded);
            }
            if ($failure === null) {
                return response()->json(['success' => false, 'error' => 'Not connected', 'refused' => true]);
            }
            if ($failure === 'keys') {
                return response()->json(['success' => false, 'error' => $this->spotify->keysProblem(), 'refused' => false, 'keys' => true]);
            }

            return response()->json(['success' => false, 'error' => 'Could not read your Spotify playlists.', 'refused' => false]);
        }

        $playlists = [];
        $offset = 0;
        // Why the list stops short, when a page after the first failed
        $note = null;
        do {
            try {
                $data = $this->spotify->get(SpotifyApi::API_URL.'/me/playlists', $token, [
                    'offset' => $offset,
                    'limit' => 50,
                ], $status);
            } catch (SpotifyRateLimited $e) {
                // Spotify asked for fewer requests, or this app's quota is
                // used up: said, with when to try again. The playlists
                // already read stay, with that said under them.
                if ($offset === 0) {
                    return response()->json(['success' => false, 'error' => $e->getMessage(), 'refused' => false, 'limited' => true]);
                }
                $note = 'Some of your playlists couldn’t be read. '.$e->getMessage();
                break;
            }
            if (! $data || empty($data['items'])) {
                // Spotify gave nothing at all for the first page: said so,
                // rather than "no playlists". refused: it turned the token
                // down (401, or a 403 as its Personal tier gives an account
                // the app's owner hasn't added), so connecting again may
                // help; otherwise it failed just then.
                if (! $data && $offset === 0) {
                    return response()->json(['success' => false, 'error' => 'Could not read your Spotify playlists.',
                        'refused' => $status === 401 || $status === 403]);
                }
                // A later page failed: not the end of the list
                if (! $data) {
                    $note = 'Some of your playlists couldn’t be read. Try again in a moment.';
                }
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

        return response()->json(['success' => true, 'playlists' => $playlists] + ($note !== null ? ['note' => $note] : []));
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

        $token = $this->spotify->anyToken($request->user(), $failure);
        if ($token === null) {
            return response()->json(['success' => false, 'error' => $this->noTokenReason($failure)]);
        }

        // Only fields whose names Spotify's February 2026 changes left alone:
        // the count comes with the songs (fetchPlaylistTracks)
        try {
            $info = $this->spotify->getPage(SpotifyApi::API_URL.'/playlists/'.rawurlencode($playlistId), $token, [
                'fields' => 'name,images,owner.id',
            ], $status);
        } catch (SpotifyRateLimited $e) {
            return response()->json([
                'success' => false,
                'error' => $e->getMessage(),
                'retry_after' => $e->retryAfter,
            ]);
        }
        if (! $info) {
            return response()->json(['success' => false, 'error' => in_array($status, [401, 403], true)
                ? 'Spotify didn’t let this app read that playlist.'
                : 'Could not fetch playlist — is it public?']);
        }
        // Spotify keeps the songs of its own playlists from apps on its
        // Personal tier (their items answer 404): say so without asking
        if (($info['owner']['id'] ?? '') === 'spotify') {
            return response()->json([
                'success' => false,
                'error' => 'Spotify doesn’t let apps read the songs in its own playlists (like Discover Weekly). Paste the songs as a list instead.',
            ]);
        }

        $read = $this->fetchPlaylistTracks($playlistId, $token);
        ['songs' => $songs, 'complete' => $complete] = $read;
        $playlistTotal = $read['total'] ?? count($songs);

        // No songs: say why, not "0 songs"
        $why = $this->noSongsReason($read, ' Paste the songs as a list instead.');
        if ($why !== null) {
            return response()->json(['success' => false, 'error' => $why, 'retry_after' => $read['retryAfter']]);
        }

        return response()->json([
            'success' => true,
            'name' => $info['name'] ?? 'Untitled',
            'image' => $info['images'][0]['url'] ?? '',
            'songs' => $songs,
            'total' => count($songs),
            'playlistTotal' => max($playlistTotal, count($songs)),
            'incomplete' => ! $complete,
        ] + self::limitOf($read));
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

        $token = $this->spotify->anyToken($request->user(), $failure);
        if ($token === null) {
            return response()->json(['success' => false, 'error' => $this->noTokenReason($failure)]);
        }

        $read = $this->fetchPlaylistTracks($playlistId, $token);
        // Nothing read: say why rather than show an empty list
        $why = $this->noSongsReason($read, '');
        if ($why !== null) {
            return response()->json(['success' => false, 'error' => $why, 'retry_after' => $read['retryAfter']]);
        }

        // Some read, then a page failed: the page says the list stops
        // short, as for a pasted link (import_url)
        return response()->json(['success' => true, 'songs' => $read['songs']] + ($read['complete'] ? [] : [
            'incomplete' => true,
            'playlistTotal' => max($read['total'] ?? 0, count($read['songs'])),
        ] + self::limitOf($read)));
    }

    /**
     * What a read cut short by Spotify's 429 says to add (the page puts it
     * under the songs): Spotify's limit or busy moment, and when to try
     * again.
     *
     * @param  array{limit: string|null}  $read  fetchPlaylistTracks's
     * @return array{limit?: string}
     */
    private static function limitOf(array $read): array
    {
        return $read['limit'] !== null ? ['limit' => $read['limit']] : [];
    }

    // ============================================================
    // IMPORT HELPERS
    // ============================================================

    /**
     * Why a playlist couldn't be read without any token, the user's own or
     * the app's (SpotifyApi::anyToken's $failure): the server's keys, which
     * only setting them right fixes, or Spotify's token service failing or
     * busy just then, which passes.
     */
    private function noTokenReason(?string $failure): string
    {
        return match ($failure) {
            'keys' => $this->spotify->keysProblem(),
            'refused' => (new SpotifyConnectionEnded)->getMessage(),
            default => 'Spotify couldn’t read that playlist just now. Try again in a moment.',
        };
    }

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
     * list ending, or the first page had a shape this code doesn't read;
     * `refused` is true when Spotify said no (401, 403, 404: for this app,
     * this playlist's songs aren't to be read); `retryAfter` is Spotify's
     * wait, if it gave one, and `limit` the sentence for it (its limit for
     * this app used up, or busy, and when to try again); `total` is how many
     * entries Spotify says the playlist has (null if it didn't say), and
     * `entries` how many it sent, songs or not.
     *
     * @return array{songs: array<int, array<string, mixed>>, complete: bool, refused: bool, retryAfter: int, limit: string|null, total: int|null, entries: int}
     */
    private function fetchPlaylistTracks(string $playlistId, string $token): array
    {
        $songs = [];
        $offset = 0;
        $complete = true;
        $refused = false;
        $retryAfter = 0;
        $limit = null;
        $total = null;
        $entries = 0;

        do {
            $status = 0;
            try {
                $data = $this->spotify->getPage(SpotifyApi::playlistItemsUrl($playlistId), $token, [
                    'offset' => $offset,
                    'limit' => 100,
                ] + SpotifyApi::PLAYLIST_ITEMS_QUERY, $status);
            } catch (SpotifyRateLimited $e) {
                $data = null;
                $retryAfter = $e->retryAfter;
                $limit = $e->getMessage();
            }
            // A failed page (429, 5xx, timeout) is not the end of the list.
            if ($data === null) {
                $complete = false;
                $refused = in_array($status, [401, 403, 404], true);
                break;
            }
            if ($offset === 0 && is_numeric($data['total'] ?? null)) {
                $total = (int) $data['total'];
            }
            if (empty($data['items']) || ! is_array($data['items'])) {
                break;
            }
            // Entries of a shape this code doesn't read: not "an empty playlist"
            if ($offset === 0 && SpotifyApi::entriesUnreadable($data['items'])) {
                Log::warning('Spotify sent a linked playlist in a shape this app does not read', ['entries' => count($data['items']), 'total' => $total]);
                $complete = false;
                break;
            }
            $entries += count($data['items']);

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

        return ['songs' => $songs, 'complete' => $complete, 'refused' => $refused, 'retryAfter' => $retryAfter, 'limit' => $limit, 'total' => $total, 'entries' => $entries];
    }

    /**
     * Why a playlist read (fetchPlaylistTracks) gave no songs, or null when it
     * gave some (or the playlist is empty). $after ends the sentences that
     * aren't "try again".
     *
     * @param  array{songs: array<int, array<string, mixed>>, complete: bool, refused: bool, retryAfter: int, limit: string|null, total: int|null, entries: int}  $read
     */
    private function noSongsReason(array $read, string $after): ?string
    {
        if ($read['songs'] !== []) {
            return null;
        }
        if ($read['limit'] !== null) {
            return $read['limit'];
        }
        // Spotify said no (it may refuse the app's own token, used for
        // accounts without Spotify linked: its docs list a signed-in
        // account's permission for a playlist's songs), or sent none of a
        // playlist that has some
        if ($read['refused'] || ($read['complete'] && $read['entries'] === 0 && ($read['total'] ?? 0) > 0)) {
            return 'Spotify didn’t share this playlist’s songs with this app.'.$after;
        }
        if (! $read['complete']) {
            return 'Couldn’t read this playlist’s songs from Spotify. Try again in a minute'.($after === '' ? '.' : ', or paste the songs as a list.');
        }
        // Entries, but none a song that can come here
        if ($read['entries'] > 0) {
            return 'None of this playlist’s songs can come here: it holds only local files, podcast episodes or songs Spotify no longer has.';
        }

        return null;
    }
}

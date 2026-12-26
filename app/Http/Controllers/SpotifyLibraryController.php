<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\SpotifyApi;
use App\Support\SpotifyConnectionEnded;
use App\Support\SpotifyLibraryImporter;
use App\Support\SpotifyRateLimited;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/**
 * Whole-library Spotify import, driven chunk by chunk from the browser:
 * `plan` lists the sources, `import` pulls a few pages of one of them per
 * call (see SpotifyLibraryImporter). Two ways in: the signed-in account's
 * own library through its OAuth token (Liked Songs + every playlist), or any
 * public profile through the app's own credentials (its public playlists
 * only). Same action-based JSON contract as the other endpoints.
 */
class SpotifyLibraryController extends Controller
{
    /** The longest wait for Spotify (seconds) the page sits out on its own before it asks again. */
    private const LONGEST_RETRY = 60;

    public function __construct(
        private SpotifyApi $spotify,
        private SpotifyLibraryImporter $importer,
    ) {}

    public function __invoke(Request $request): JsonResponse
    {
        $user = $request->user();

        try {
            $payload = match ($request->input('action', '')) {
                'plan' => $this->plan($request, $user),
                'import' => $this->import($request, $user),
                default => ['success' => false, 'error' => 'Invalid action'],
            };
        } catch (SpotifyConnectionEnded $e) {
            // Spotify turned the token down, and then wouldn't refresh it: the
            // import stops there, as for an ended connection below
            $payload = ['success' => false, 'error' => $e->getMessage(), 'ended' => true];
        } catch (SpotifyRateLimited $e) {
            // A short wait the page sits out before it asks again
            // (retry_after). A long one, or the app's quota used up, it
            // doesn't (limited): Spotify asks apps not to retry those on
            // their own, so the import stops there and says when to try
            // again.
            $payload = ['success' => false, 'error' => $e->getMessage()]
                + ($e->quota || $e->retryAfter > self::LONGEST_RETRY ? ['limited' => true] : ['retry_after' => $e->retryAfter]);
        }

        return response()->json($payload);
    }

    private function plan(Request $request, User $user): array
    {
        $profile = $request->input('profile');
        if (is_string($profile) && trim($profile) !== '') {
            $spotifyUserId = SpotifyLibraryImporter::profileIdFrom($profile);
            if ($spotifyUserId === null) {
                return ['success' => false, 'error' => 'Paste a Spotify profile link (open.spotify.com/user/…)'];
            }
            $token = $this->spotify->anyToken($user, $failure);
            if ($token === null) {
                return ['success' => false, 'error' => match ($failure) {
                    'keys' => $this->spotify->keysProblem(),
                    'refused' => self::ended(),
                    default => 'Spotify couldn’t read that profile just now. Try again in a moment.',
                }] + ($failure === 'refused' ? ['ended' => true] : []);
            }
            $plan = $this->importer->planPublicProfile($user, $spotifyUserId, $token);
            if ($plan === null) {
                // Spotify's February 2026 changes removed listing another
                // user's playlists for apps on its Personal tier, so this may
                // fail for any profile, public or not
                return ['success' => false, 'error' => 'Couldn’t list that profile’s playlists: Spotify may no longer let this app see someone else’s playlists. Paste each playlist’s link instead.'];
            }

            return ['success' => true] + $plan;
        }

        $token = $this->spotify->userToken($user, $failure);
        if ($token === null) {
            return ['success' => false, 'error' => match (true) {
                $failure === 'keys' => $this->spotify->keysProblem(),
                $failure === 'refused' => self::ended(),
                $failure === 'failed' || $failure === 'busy' => 'Spotify couldn’t read your library just now. Try again in a moment.',
                default => 'Connect Spotify first, or paste a public profile link',
            }] + ($failure === 'refused' ? ['ended' => true] : []);
        }
        $plan = $this->importer->plan($user, $token);
        if ($plan === null) {
            return ['success' => false, 'error' => 'Could not read your Spotify library'];
        }

        return ['success' => true] + $plan;
    }

    private function import(Request $request, User $user): array
    {
        $kind = $request->input('kind');
        $id = $request->input('id', '');
        $offset = filter_var($request->input('offset', 0), FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);

        $validId = $kind === 'liked'
            ? ($id === '' || $id === null)
            : (is_string($id) && preg_match('/^[A-Za-z0-9]{1,64}$/', $id) === 1);

        if (! in_array($kind, ['liked', 'playlist'], true) || ! $validId || $offset === false) {
            return ['success' => false, 'error' => 'Invalid import request'];
        }

        // Liked Songs are only readable through the user's own token; public
        // playlists can also be read with the app's credentials.
        // No token: the page shows the sentence for the source, in its status
        // line and in a toast after the reload. It names the server's keys
        // when they are missing or refused, says the connection has ended
        // when Spotify won't refresh the account's token (SpotifyApi::
        // userToken drops it), to connect first for Liked Songs with no
        // token of the user's own, and else to try again: Spotify failing
        // or busy just then passes.
        $token = $kind === 'liked' ? $this->spotify->userToken($user, $failure) : $this->spotify->anyToken($user, $failure);
        if ($token === null) {
            return [
                'success' => false,
                'error' => match (true) {
                    $failure === 'keys' => $this->spotify->keysProblem(),
                    $failure === 'refused' => self::ended(),
                    $kind !== 'liked' => 'Spotify couldn’t read that playlist just now. Try again in a moment.',
                    $failure === 'failed' || $failure === 'busy' => 'Spotify couldn’t read your Liked Songs just now. Try again in a moment.',
                    default => 'Connect Spotify first',
                },
            ] + ($failure === 'refused' ? ['ended' => true] : []);
        }

        // Chunks of one library must not interleave (two tabs, a double
        // click): the first call would reset a playlist the other is filling.
        $result = Cache::lock('spotify-library-import:'.$user->id, 30)->get(
            fn () => $this->importer->importChunk($user, $token, $kind, (string) $id, $offset),
        );

        if ($result === false) {
            return ['success' => false, 'error' => 'An import is already running'];
        }
        if ($result === null) {
            return ['success' => false, 'error' => 'Could not read that playlist from Spotify'];
        }
        // A ceiling was reached: what fitted is saved, and the page stops
        // this source there and shows the sentence for it, in its status
        // line and in a toast after the reload.
        if (isset($result['error'])) {
            return ['success' => false] + $result;
        }

        return ['success' => true] + $result;
    }

    /** The account's Spotify connection just ended (SpotifyApi::userToken's 'refused'). */
    private static function ended(): string
    {
        return (new SpotifyConnectionEnded)->getMessage();
    }
}

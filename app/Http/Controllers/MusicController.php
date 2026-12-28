<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Music\PlayerActions;
use App\Http\Controllers\Music\PlaylistActions;
use App\Http\Controllers\Music\SongActions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * POST /save-music: one address for every change to a library, told apart by
 * `action`. This picks the action and runs it, in a transaction if it writes;
 * the actions are in Music/, by job.
 *
 * A port of the legacy save-music.php action dispatcher, per authenticated
 * user. Response shapes (keys and success/error strings) are byte-compatible
 * with the legacy endpoint: the frontend JS depends on them.
 */
class MusicController extends Controller
{
    public function __invoke(Request $request, PlaylistActions $playlists, SongActions $songs, PlayerActions $player): JsonResponse
    {
        $user = $request->user();
        $action = $request->input('action', '');

        $payload = match ($action) {
            // The player: what plays, what was played
            'switch' => DB::transaction(fn () => $player->switchSong($request, $user)),
            'switchPlaylist' => DB::transaction(fn () => $player->switchPlaylist($request, $user)),
            'recordPlay' => DB::transaction(fn () => $player->recordPlay($request, $user)),
            'stats' => $player->stats($request, $user),
            'getAll' => $player->getAll($user),

            // Songs
            'add' => DB::transaction(fn () => $songs->addSong($request, $user)),
            'addBatch' => DB::transaction(fn () => $songs->addBatch($request, $user)),
            'delete' => DB::transaction(fn () => $songs->deleteSong($request, $user)),
            'moveSong' => DB::transaction(fn () => $songs->moveSong($request, $user)),
            'copySong' => DB::transaction(fn () => $songs->copySong($request, $user)),
            'favorite' => DB::transaction(fn () => $songs->favorite($request, $user)),
            'searchLibrary' => $songs->searchLibrary($request, $user),

            // Playlists
            'createPlaylist' => DB::transaction(fn () => $playlists->createPlaylist($request, $user)),
            'getPlaylist' => $playlists->getPlaylist($request, $user),
            'rename' => DB::transaction(fn () => $playlists->renamePlaylist($request, $user)),
            'recolor' => DB::transaction(fn () => $playlists->recolorPlaylist($request, $user)),
            'setCover' => DB::transaction(fn () => $playlists->setCover($request, $user)),
            'reorder' => DB::transaction(fn () => $playlists->reorderPlaylist($request, $user)),
            'share' => DB::transaction(fn () => $playlists->sharePlaylist($request, $user)),
            'unshare' => DB::transaction(fn () => $playlists->unsharePlaylist($request, $user)),
            'deletePlaylist' => DB::transaction(fn () => $playlists->deletePlaylist($request, $user)),

            default => ['success' => false, 'error' => 'Invalid action'],
        };

        return response()->json($payload);
    }
}

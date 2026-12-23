<?php

namespace App\Http\Controllers;

use App\Support\AppBuild;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * GET /js/script.js?v=<build>: the app's script, the files AppBuild::SCRIPT
 * lists joined into one (see AppBuild for why one). Public like the files
 * in public/, and outside the web group (routes/web.php): no session,
 * cookie or database.
 *
 * Asked for by this build's own ?v=, the answer never changes, so browsers
 * and Cloudflare may keep it for a year. Asked for by another build's (a page
 * from before or after a deploy that reached this server while the deploy
 * rolled over), this build's script still answers, so the page loads, but
 * nothing may keep it: kept under that address it would stand in for the
 * other build's script. Nor while the newest file is under two seconds old
 * (saved just now, locally): the build's number is in whole seconds, so a
 * second save within the same one would change the script but not the
 * address.
 */
class AppScriptController extends Controller
{
    public function __invoke(Request $request): Response
    {
        $script = AppBuild::script();
        $build = AppBuild::id();
        $keep = $request->query('v') === (string) $build && now()->getTimestamp() - $build >= 2;

        $response = response($script, 200, ['Content-Type' => 'text/javascript; charset=utf-8'])
            ->header('Cache-Control', $keep ? 'public, max-age=31536000, immutable' : 'no-store');
        $response->setEtag(hash('xxh128', $script));
        $response->isNotModified($request);

        return $response;
    }
}

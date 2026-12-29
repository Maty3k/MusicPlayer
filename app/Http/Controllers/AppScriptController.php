<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersForOneBuild;
use App\Support\AppBuild;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * GET /js/script.js?v=<build>: the app's script, the files AppBuild::SCRIPT
 * lists joined into one (see AppBuild for why one). Public like the files
 * in public/, and outside the web group (routes/web.php): no session,
 * cookie or database. Kept for a year, but only for its own build
 * (AnswersForOneBuild).
 */
class AppScriptController extends Controller
{
    use AnswersForOneBuild;

    public function __invoke(Request $request): Response
    {
        return $this->answerForBuild($request, AppBuild::script(), 'text/javascript');
    }
}

<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\AnswersForOneBuild;
use App\Support\AppBuild;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * GET /css/styles.css?v=<build>: the stylesheet of the player and the
 * sign-in pages, the files AppBuild::STYLES lists joined into one. Served
 * the way the app's script is (AppScriptController).
 */
class AppStylesController extends Controller
{
    use AnswersForOneBuild;

    public function __invoke(Request $request): Response
    {
        return $this->answerForBuild($request, AppBuild::styles(), 'text/css');
    }
}

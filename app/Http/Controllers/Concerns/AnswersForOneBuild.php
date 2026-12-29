<?php

namespace App\Http\Controllers\Concerns;

use App\Support\AppBuild;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * For the files the app joins from several (/js/script.js, /css/styles.css;
 * see AppBuild for why joined), asked for with ?v=<build>.
 *
 * Asked for by this build's own ?v=, the answer never changes, so browsers
 * and Cloudflare may keep it for a year. Asked for by another build's (a page
 * from before or after a deploy that reached this server while the deploy
 * rolled over), this build's file still answers, so the page loads, but
 * nothing may keep it: kept under that address it would stand in for the
 * other build's file. Nor while the newest file is under two seconds old
 * (saved just now, locally): the build's number is in whole seconds, so a
 * second save within the same one would change the file but not the
 * address.
 */
trait AnswersForOneBuild
{
    protected function answerForBuild(Request $request, string $content, string $type): Response
    {
        $build = AppBuild::id();
        $keep = $request->query('v') === (string) $build && now()->getTimestamp() - $build >= 2;

        $response = response($content, 200, ['Content-Type' => $type.'; charset=utf-8'])
            ->header('Cache-Control', $keep ? 'public, max-age=31536000, immutable' : 'no-store');
        $response->setEtag(hash('xxh128', $content));
        $response->isNotModified($request);

        return $response;
    }
}

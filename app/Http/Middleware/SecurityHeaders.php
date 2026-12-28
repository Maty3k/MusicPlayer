<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The headers every page and JSON answer carries: the browser must not guess
 * a file's type (an upload served back is exactly the type the server says),
 * other sites cannot put the app in a frame (clickjacking), and other sites
 * learn the site's name from a link, never the page's address.
 *
 * One neighbour may show the app in a frame: My Lists, at notes.<this site>.
 * Browsers go by frame-ancestors; X-Frame-Options, which can't name another
 * site, is for those too old to know it.
 */
class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'SAMEORIGIN');
        // Added, not replaced: an uploaded file's answer has a policy of its own (sandbox)
        $response->headers->set('Content-Security-Policy', "frame-ancestors 'self' https://notes.{$request->getHost()}", false);
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');

        return $response;
    }
}

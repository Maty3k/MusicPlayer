<?php

namespace App\Http\Controllers;

use App\Support\ErrorAlerts;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Errors the player page hits in the browser (the catcher at the top of
 * player.blade.php sends them): logged, and emailed through ErrorAlerts.
 * Everything here comes from the page, so each field is cut to size and
 * only a path (never another site's address) is kept for where it happened.
 */
class ClientErrorController extends Controller
{
    public function __invoke(Request $request): Response
    {
        $text = fn (string $key, int $max) => Str::limit(
            is_string($v = $request->input($key)) ? trim($v) : '', $max, '…');
        $int = fn (string $key) => max(0, min(10_000_000, (int) $request->input($key, 0)));

        $error = [
            'message' => $text('message', 500),
            'source' => self::ownPath($text('source', 300)),
            'line' => $int('line'),
            'column' => $int('column'),
            'stack' => $text('stack', 3000),
            'page' => self::ownPath($text('page', 300)),
            'agent' => Str::limit((string) $request->userAgent(), 200, '…'),
        ];
        if ($error['message'] === '') {
            return response()->noContent();
        }

        Log::warning('Browser error: '.$error['message'], $error + ['user' => $request->user()?->id]);
        ErrorAlerts::client($error, $request->user()?->id);

        return response()->noContent();
    }

    /** This site's path for an address on it; another site's is named by its host only */
    private static function ownPath(string $url): string
    {
        if ($url === '' || ! preg_match('~^[a-z][a-z0-9+.-]*://~i', $url)) {
            return $url;
        }
        $host = parse_url($url, PHP_URL_HOST) ?: '';
        if ($host !== request()->getHost()) {
            return $host !== '' ? $host : 'another site';
        }

        return '/'.ltrim((string) parse_url($url, PHP_URL_PATH), '/');
    }
}

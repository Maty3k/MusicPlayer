<?php

namespace App\Http\Controllers;

use App\Support\AppBuild;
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
 * A place in the app's script, which is several files joined
 * (AppBuild::SCRIPT), is named by the file and line it came from.
 */
class ClientErrorController extends Controller
{
    public function __invoke(Request $request): Response
    {
        $text = fn (string $key, int $max) => Str::limit(
            is_string($v = $request->input($key)) ? trim($v) : '', $max, '…');
        $int = fn (string $key) => max(0, min(10_000_000, (int) $request->input($key, 0)));

        $source = $text('source', 300);
        $line = $int('line');
        if ($from = self::inAppScript($source, $line)) {
            [$source, $line] = $from;
        }

        $error = [
            'message' => $text('message', 500),
            'source' => self::ownPath($source),
            'line' => $line,
            'column' => $int('column'),
            'stack' => self::stackInAppScript($text('stack', 3000)),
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

    /**
     * Where a line of this build's app script (/js/script.js?v=<build>)
     * comes from: its file and that file's line. It goes by the address,
     * the build the page asked for: while a deploy rolls over, the script
     * that ran under it can be another build's (DEPLOY.md), and then the
     * place named can be off. Another build's address can't be told (its
     * files may differ), so it stays as it came.
     *
     * @return array{0: string, 1: int}|null
     */
    private static function inAppScript(string $url, int $line): ?array
    {
        $parts = parse_url($url);
        if (! is_array($parts) || ($parts['host'] ?? '') !== request()->getHost() || ($parts['path'] ?? '') !== '/js/script.js') {
            return null;
        }
        parse_str($parts['query'] ?? '', $query);

        return ($query['v'] ?? null) === (string) AppBuild::id() ? AppBuild::source($line) : null;
    }

    /** A stack's places in this build's app script, by their files */
    private static function stackInAppScript(string $stack): string
    {
        return preg_replace_callback('~(https?://[^\s()/]+/js/script\.js\?v=\d+):(\d+):(\d+)~', function (array $m): string {
            $from = self::inAppScript($m[1], (int) $m[2]);

            return $from ? "{$from[0]}:{$from[1]}:{$m[3]}" : $m[0];
        }, $stack) ?? $stack;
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

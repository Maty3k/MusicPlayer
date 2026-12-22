<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

/**
 * Emails the maintainer about errors, so a broken page is heard about from
 * the server rather than from users: server exceptions (the ones Laravel
 * reports, so not validation, 404s or sign-in failures) and errors the
 * player page hits in the browser (ClientErrorController).
 *
 * Off unless ERROR_ALERTS_TO is set. Each distinct error (its class and
 * place, or a browser error's message and place) is emailed at most once
 * an hour; every occurrence still goes to the log. Sending never throws:
 * a failing mailer must not turn one error into a loop of them.
 */
class ErrorAlerts
{
    /** One email per distinct error per this many seconds */
    public const QUIET_SECONDS = 3600;

    private static bool $sending = false;

    public static function enabled(): bool
    {
        return filled(config('services.error_alerts.to'));
    }

    public static function exception(Throwable $e): void
    {
        if (! self::enabled()) {
            return;
        }

        // A web request has a matched route; a console command or queued job doesn't
        $request = app()->bound('request') && request()->route() !== null ? request() : null;
        $where = self::shortPath($e->getFile()).':'.$e->getLine();
        $lines = [
            'Error: '.get_class($e),
            'Message: '.Str::limit($e->getMessage(), 1000),
            'Where: '.$where,
        ];
        if ($request !== null) {
            $lines[] = 'Request: '.$request->method().' '.self::maskPath($request->path());
            $lines[] = 'User: '.($request->user()?->getAuthIdentifier() ?? 'signed out');
        } else {
            $lines[] = 'Request: none (console or queue)';
        }
        $lines[] = 'Time: '.now()->toIso8601String();
        $lines[] = '';
        $lines[] = 'Trace:';
        $lines[] = self::trace($e);

        self::send(
            'server|'.get_class($e).'|'.$where,
            get_class($e).': '.$e->getMessage(),
            implode("\n", $lines),
        );
    }

    /**
     * A browser error from the player page, already trimmed and checked by
     * ClientErrorController.
     *
     * @param  array{message: string, source: string, line: int, column: int, stack: string, page: string, agent: string}  $error
     */
    public static function client(array $error, ?int $userId): void
    {
        if (! self::enabled()) {
            return;
        }

        $where = $error['source'].':'.$error['line'].':'.$error['column'];
        $body = implode("\n", [
            'Browser error: '.$error['message'],
            'Where: '.$where,
            'Page: '.self::maskPath($error['page']),
            'User: '.($userId ?? 'signed out'),
            'Browser: '.$error['agent'],
            'Time: '.now()->toIso8601String(),
            '',
            'Stack:',
            $error['stack'] !== '' ? $error['stack'] : '(none)',
        ]);

        self::send('client|'.$error['message'].'|'.$where, 'Browser: '.$error['message'], $body);
    }

    private static function send(string $signature, string $summary, string $body): void
    {
        if (self::$sending) {
            return;
        }
        // The first of its kind this hour only (add() is false while the key lives)
        if (! Cache::add('error-alert:'.sha1($signature), true, self::QUIET_SECONDS)) {
            return;
        }

        self::$sending = true;
        try {
            $subject = '['.config('app.name').'] '.Str::limit(preg_replace('/\s+/', ' ', $summary), 110);
            $body .= "\n\nThe same error is emailed at most once an hour; every occurrence is in the log.";
            Mail::raw($body, function ($message) use ($subject) {
                $message->to(config('services.error_alerts.to'))->subject($subject);
            });
        } catch (Throwable $mailError) {
            Log::warning('Could not email an error alert', ['error' => $mailError->getMessage()]);
        } finally {
            self::$sending = false;
        }
    }

    /** The first frames, with paths from the project root */
    private static function trace(Throwable $e): string
    {
        $out = [];
        foreach (array_slice($e->getTrace(), 0, 25) as $i => $frame) {
            $place = isset($frame['file']) ? self::shortPath($frame['file']).':'.($frame['line'] ?? '?') : '[internal]';
            $call = ($frame['class'] ?? '').($frame['type'] ?? '').($frame['function'] ?? '');
            $out[] = "#$i $place $call()";
        }

        return implode("\n", $out);
    }

    private static function shortPath(string $file): string
    {
        return Str::after($file, base_path().DIRECTORY_SEPARATOR);
    }

    /**
     * A path with its long segments hidden: password-reset and email
     * verification links carry their secret in the path.
     */
    private static function maskPath(string $path): string
    {
        return collect(explode('/', $path))
            ->map(fn (string $part) => strlen($part) > 24 ? '…' : $part)
            ->implode('/');
    }
}

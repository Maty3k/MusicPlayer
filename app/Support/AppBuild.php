<?php

namespace App\Support;

use RuntimeException;

/**
 * Which build of the app this server runs. The player page carries it
 * (<meta name="app-build">) and compares it with GET /version to notice a
 * deploy (script.js, "New versions"); the You page and Settings show it as
 * a date.
 *
 * It is the newest modification time of the files the page is made of. A
 * deploy checks every file out afresh, so on Laravel Cloud they all carry
 * the deploy's time: every server of one deploy answers the same number,
 * a later deploy a bigger one. Locally it moves whenever one is saved. The
 * page asks for these files with ?v=<their time> (player.blade.php), and
 * for the app's script with ?v=<this number>, so a newer build is exactly a
 * page that would load new files.
 *
 * The app's script is one file for the browser, /js/app.js (an
 * AppScriptController answer), however many files it is kept in here: the
 * SCRIPT files joined in order. Its parts reach into one another as the
 * page loads, so they have to come from one build. As separate files they
 * could not promise that: while a deploy rolls over, old and new servers
 * answer in turn, Cloudflare keeps each /js/ address for hours, and the
 * service worker falls back file by file to older copies.
 */
class AppBuild
{
    /** Under public/: what player.blade.php loads with ?v=<its time> (AppVersionTest keeps the two in step). */
    public const ASSETS = ['css/styles.css', 'vendor/gif.js/gif.js', 'js/player-debug.js', 'js/queue.js', 'js/cloud-music.js'];

    /**
     * Under public/: the app's script (/js/app.js), these files joined in
     * this order. A file split out of script.js goes before it when
     * script.js reaches into it as the page loads (the comment at the top
     * of each says).
     */
    public const SCRIPT = ['js/gif-maker.js', 'js/song-scanner.js', 'js/spotify-playback.js', 'js/script.js'];

    /** The build's number: a Unix time. */
    public static function id(): int
    {
        $times = array_map(fn (string $file): int => (int) filemtime(public_path($file)), [...self::ASSETS, ...self::SCRIPT]);
        $times[] = (int) filemtime(resource_path('views/music/player.blade.php'));

        return max($times);
    }

    /**
     * The app's script: each SCRIPT file after a line naming it, so a line
     * number in /js/app.js leads to its file. A ";" ends each file, so one
     * ending without its own (say in "}()") can't run into the next.
     */
    public static function script(): string
    {
        $parts = [];
        foreach (self::SCRIPT as $file) {
            $code = file_get_contents(public_path($file));
            if ($code === false) {
                throw new RuntimeException("The app's script is missing {$file}");
            }
            $parts[] = "/* ==== {$file} ==== */\n".rtrim($code, "\n")."\n;\n";
        }

        return implode('', $parts);
    }

    /** For people (the You page, Settings): "2026-10-15 17:59 UTC". */
    public static function label(): string
    {
        return gmdate('Y-m-d H:i', self::id()).' UTC';
    }
}

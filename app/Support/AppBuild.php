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
 * page asks for its files in public/ with ?v=<their time>
 * (player.blade.php), and for the app's script with ?v=<this number>, so a
 * newer build is exactly a page that would load new files.
 *
 * The app's script is one file for the browser, /js/script.js (an
 * AppScriptController answer), however many files it is kept in: the
 * SCRIPT files, joined in order. Its parts share one global scope and call
 * into one another, some as the page loads, so they have to come from one
 * build. As separate files they could not promise that: while a deploy
 * rolls over, old and new servers can answer in turn, browsers keep what
 * they get under each address, and the service worker falls back file by
 * file to older copies. The files live outside public/, so that nothing
 * serves one on its own, and the address is the one script.js always had,
 * so that a server from before the split still answers it, with the whole
 * app.
 *
 * The stylesheet is one file for the browser in the same way:
 * /css/styles.css (AppStylesController), the STYLES files joined in order.
 */
class AppBuild
{
    /** Under public/: what player.blade.php loads with ?v=<its time> (AppVersionTest keeps the two in step). */
    public const ASSETS = ['vendor/gif.js/gif.js', 'js/player-debug.js', 'js/cloud-music.js'];

    /**
     * From the project's root: the app's script (/js/script.js), these files
     * joined in this order. None may start with a directive such as
     * 'use strict' (AppScriptTest): joined, the first file's would hold for
     * all of them, and another file's for none. Put it inside the file's
     * own function instead, as gif-maker.js does. And none may throw as
     * the page loads: joined, that would stop every file after it too, so
     * keep a file's top level to declarations and work that can't fail.
     * A file split out of script.js goes before it, since script.js may
     * reach into it as the page loads: in one script a file's top-level
     * functions exist from the start, but what it makes as it runs (the GIF
     * maker's functions) and its let and const only once it has run. The
     * phone shell (phone.js) is the other way round: it runs as the page
     * loads and uses script.js's let and const then, so it goes after it.
     * The comment at the top of each file says what script.js uses.
     */
    public const SCRIPT = ['resources/js/gif-maker.js', 'resources/js/song-scanner.js', 'resources/js/spotify-playback.js', 'resources/js/queue.js', 'resources/js/playlist-import.js', 'resources/js/lyrics.js', 'resources/js/desktop.js', 'resources/js/script.js', 'resources/js/phone.js'];

    /**
     * From the project's root: the stylesheet (/css/styles.css), these files
     * joined in this order. The order is part of the styles: of two rules
     * that weigh the same, the later one wins, and the later files count on
     * it (the phone's and the desktop's restyle what the first ones set).
     * So a new file goes where its rules have to win, mostly at the end, and
     * moving one changes how the app looks. Each has to close every block
     * and comment it opens, or it would swallow the files after it
     * (AppStylesTest).
     */
    public const STYLES = [
        'resources/css/room.css', 'resources/css/song-list.css', 'resources/css/windows.css',
        'resources/css/turntable.css', 'resources/css/song-scanner.css', 'resources/css/gif-maker.css',
        'resources/css/crate.css', 'resources/css/auth.css', 'resources/css/uploads-and-playlists.css',
        'resources/css/themes.css', 'resources/css/phone.css', 'resources/css/quiet.css',
        'resources/css/quiet-windows.css', 'resources/css/desktop-crate.css', 'resources/css/phone-tabs.css',
        'resources/css/first-run.css', 'resources/css/desktop.css', 'resources/css/desktop-pages.css',
        'resources/css/desktop-panel.css', 'resources/css/desktop-polish.css', 'resources/css/iphone.css',
        'resources/css/phone-landscape.css',
    ];

    /** The build's number: a Unix time. */
    public static function id(): int
    {
        $times = array_map(fn (string $file): int => (int) filemtime(public_path($file)), self::ASSETS);
        foreach ([...self::SCRIPT, ...self::STYLES] as $file) {
            $times[] = (int) filemtime(base_path($file));
        }
        foreach (self::templates() as $file) {
            $times[] = (int) filemtime($file);
        }

        return max($times);
    }

    /**
     * The page's templates: player.blade.php and those it includes, which
     * are all kept beside it or in a folder there (AppVersionTest).
     *
     * @return list<string>
     */
    private static function templates(): array
    {
        $folder = resource_path('views/music');

        return [...glob("$folder/*.blade.php") ?: [], ...glob("$folder/*/*.blade.php") ?: []];
    }

    /**
     * The app's script: each SCRIPT file after a line naming it, so a line
     * number in /js/script.js leads to its file (source() finds it). A ";"
     * ends each file, so one ending without its own (say in "}()") can't
     * run into the next.
     */
    public static function script(): string
    {
        return implode('', array_map(
            fn (array $part): string => "/* ==== {$part[0]} ==== */\n{$part[1]}\n;\n",
            self::parts(self::SCRIPT),
        ));
    }

    /** The stylesheet: each STYLES file after a line naming it. */
    public static function styles(): string
    {
        return implode('', array_map(
            fn (array $part): string => "/* ==== {$part[0]} ==== */\n{$part[1]}\n",
            self::parts(self::STYLES),
        ));
    }

    /**
     * Where line $line of the app's script comes from: its file and that
     * file's line, or null for a line of the joining (a file's name, the ";"
     * after it) or one past the end. For error reports from the page
     * (ClientErrorController).
     *
     * @return array{0: string, 1: int}|null
     */
    public static function source(int $line): ?array
    {
        $at = 1; // the line naming the next file
        foreach (self::parts(self::SCRIPT) as [$file, $code]) {
            $lines = substr_count($code, "\n") + 1;
            if ($line > $at && $line <= $at + $lines) {
                return [$file, $line - $at];
            }
            $at += $lines + 2; // its name, its code, its ";"
        }

        return null;
    }

    /** For people (the You page, Settings): "2026-10-15 17:59 UTC". */
    public static function label(): string
    {
        return gmdate('Y-m-d H:i', self::id()).' UTC';
    }

    /**
     * @param  list<string>  $files
     * @return list<array{0: string, 1: string}> each file, and its code without its last newlines
     */
    private static function parts(array $files): array
    {
        $parts = [];
        foreach ($files as $file) {
            $code = @file_get_contents(base_path($file));
            if ($code === false) {
                throw new RuntimeException("The app is missing {$file}");
            }
            $parts[] = [$file, rtrim($code, "\n")];
        }

        return $parts;
    }
}

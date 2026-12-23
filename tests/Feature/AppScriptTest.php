<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\AppBuild;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

// The app's script, /js/script.js: the files it is kept in, joined, from
// one build (App\Support\AppBuild, AppScriptController)
class AppScriptTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // A while after the newest file was saved: a build saved just now is
        // never kept (test_a_build_saved_just_now_is_not_kept)
        $this->travelTo(Carbon::createFromTimestamp(AppBuild::id() + 60));
    }

    private function url(string|int|null $build): string
    {
        return '/js/script.js'.($build === null ? '' : '?v='.$build);
    }

    private function listener(): User
    {
        return User::forceCreate([
            'name' => 'Pat',
            'email' => 'pat@example.com',
            'password' => bcrypt('a-long-password'),
            'email_verified_at' => now(),
        ]);
    }

    /** A SCRIPT file's code as the script holds it: without its last newlines */
    private function code(string $file): string
    {
        return rtrim((string) file_get_contents(base_path($file)), "\n");
    }

    public function test_it_is_its_files_in_order_each_after_a_line_naming_it(): void
    {
        $response = $this->get($this->url(AppBuild::id()))->assertOk();

        $this->assertSame('text/javascript; charset=utf-8', $response->headers->get('Content-Type'));
        $script = $response->getContent();
        $this->assertSame(AppBuild::script(), $script);

        $at = 0;
        foreach (AppBuild::SCRIPT as $file) {
            $found = strpos($script, "/* ==== {$file} ==== */\n".$this->code($file)."\n;\n", $at);
            $this->assertNotFalse($found, "{$file} is in the script whole, after its line, in its turn");
            $at = $found + 1;
        }
        // Nothing but them
        $this->assertSame(
            array_sum(array_map(fn (string $f): int => strlen("/* ==== {$f} ==== */\n".$this->code($f)."\n;\n"), AppBuild::SCRIPT)),
            strlen($script),
        );
    }

    // Joined, the first file's 'use strict' would hold for every file after
    // it (a comment before it doesn't end the directives), and any other
    // file's for none: no file may start with one
    public function test_no_file_of_it_starts_with_a_directive(): void
    {
        // (possessive: a comment may not give back its "didn't")
        $directive = '~\A(?:\s++|//[^\n]*+|/\*.*?\*/)*+[\'"]~s';
        $this->assertMatchesRegularExpression($directive, "// A file\n/* about it */\n'use strict';\nlet a;");
        $this->assertDoesNotMatchRegularExpression($directive, "// It didn't start with one\nlet a = 'x';");

        foreach (AppBuild::SCRIPT as $file) {
            $this->assertDoesNotMatchRegularExpression($directive, $this->code($file), "{$file} starts with a directive");
        }
    }

    public function test_its_own_build_is_kept_for_a_year_without_a_session(): void
    {
        DB::enableQueryLog();

        // Signed out, like the files in public/
        $response = $this->get($this->url(AppBuild::id()))->assertOk();

        $cache = (string) $response->headers->get('Cache-Control');
        foreach (['public', 'max-age=31536000', 'immutable'] as $part) {
            $this->assertStringContainsString($part, $cache);
        }
        $this->assertStringNotContainsString('no-store', $cache);
        $this->assertFalse($response->headers->has('Set-Cookie'));
        $this->assertSame([], DB::getQueryLog());
    }

    // While a deploy rolls over, a page of one build can reach a server of
    // another: it gets this server's script, which nobody may keep under the
    // other build's address
    public function test_another_builds_address_gets_this_script_never_kept(): void
    {
        foreach ([AppBuild::id() - 1, AppBuild::id() + 1, 'x', null] as $build) {
            $response = $this->get($this->url($build))->assertOk();

            $this->assertSame(AppBuild::script(), $response->getContent());
            $cache = (string) $response->headers->get('Cache-Control');
            $this->assertStringContainsString('no-store', $cache, 'v='.var_export($build, true));
            $this->assertStringNotContainsString('max-age', $cache);
            $this->assertStringNotContainsString('public', $cache);
        }
    }

    // The build's number is in whole seconds: a second save within the same
    // one would change the script, but not its address
    public function test_a_build_saved_just_now_is_not_kept(): void
    {
        foreach ([0, 1] as $after) {
            $this->travelTo(Carbon::createFromTimestamp(AppBuild::id() + $after));
            $cache = (string) $this->get($this->url(AppBuild::id()))->assertOk()->headers->get('Cache-Control');
            $this->assertStringContainsString('no-store', $cache, "{$after} s after the save");
        }
        $this->travelTo(Carbon::createFromTimestamp(AppBuild::id() + 2));
        $this->assertStringContainsString('immutable', (string) $this->get($this->url(AppBuild::id()))->headers->get('Cache-Control'));
    }

    public function test_an_unchanged_script_is_not_sent_again(): void
    {
        $first = $this->get($this->url(AppBuild::id()))->assertOk();
        $etag = (string) $first->headers->get('ETag');
        $this->assertNotSame('', $etag);

        $this->get($this->url(AppBuild::id()), ['If-None-Match' => $etag])->assertStatus(304);
        $this->get($this->url(AppBuild::id()), ['If-None-Match' => '"something-else"'])->assertOk();
    }

    // A file at the script's address in public/ would be served as it is,
    // past the joining and the build check
    public function test_no_file_in_public_stands_in_for_it(): void
    {
        $this->assertFileDoesNotExist(public_path('js/script.js'));
        foreach (AppBuild::SCRIPT as $file) {
            $this->assertStringStartsNotWith('public/', $file);
            $this->assertFileExists(base_path($file));
        }
    }

    public function test_the_page_loads_the_script_of_its_own_build_once(): void
    {
        $listener = $this->listener();
        $html = $this->actingAs($listener)->get('/')->assertOk()->getContent();

        $this->assertSame(1, substr_count($html, '/js/script.js?v='.AppBuild::id().'"></script>'));
        // None of its files on their own
        $this->assertStringNotContainsString('resources/js/', $html);
        // After the debug hooks it may call, before the Cloudflare source and
        // the Spotify SDK that call into it
        config(['services.cloud_music.url' => 'https://worker.example', 'services.cloud_music.token' => 'test-token']);
        $this->actingAs($listener)->get('/')->assertOk()->assertSeeInOrder([
            '/js/player-debug.js?v=', '/js/script.js?v=', '/js/cloud-music.js?v=', 'https://sdk.scdn.co/spotify-player.js',
        ], false);
    }

    public function test_a_newer_file_of_the_script_makes_a_newer_build(): void
    {
        foreach (AppBuild::SCRIPT as $file) {
            $path = base_path($file);
            $was = filemtime($path);
            $later = AppBuild::id() + 60;
            try {
                touch($path, $later);
                clearstatcache();
                $this->assertSame($later, AppBuild::id(), $file);
            } finally {
                touch($path, $was);
                clearstatcache();
            }
        }
    }

    // Its address carries the build, the newest of all the page's files, not
    // its own files' time. A deploy checks out every file with one time, so
    // only a newer file elsewhere tells the two apart.
    public function test_its_address_is_the_builds_not_its_files_time(): void
    {
        $path = public_path(AppBuild::ASSETS[0]);
        $was = filemtime($path);
        $later = AppBuild::id() + 60;
        try {
            touch($path, $later);
            clearstatcache();
            $this->assertSame($later, AppBuild::id());
            $this->travelTo(Carbon::createFromTimestamp($later + 60));
            $own = max(array_map(fn (string $f): int => (int) filemtime(base_path($f)), AppBuild::SCRIPT));
            $this->assertLessThan($later, $own);

            $html = $this->actingAs($this->listener())->get('/')->assertOk()->getContent();
            $this->assertSame(1, substr_count($html, '/js/script.js?v='.$later.'"></script>'));
            $this->assertStringContainsString('immutable', (string) $this->get($this->url($later))->headers->get('Cache-Control'));
            $this->assertStringContainsString('no-store', (string) $this->get($this->url($own))->headers->get('Cache-Control'));
        } finally {
            touch($path, $was);
            clearstatcache();
        }
    }

    // source() counts lines by "\n". A browser also ends one at "\r" and at
    // U+2028 and U+2029, even inside a string, so with one of those in a
    // file every error line after it would be put in the wrong place.
    public function test_its_files_end_lines_with_newlines_only(): void
    {
        foreach (AppBuild::SCRIPT as $file) {
            $code = (string) file_get_contents(base_path($file));
            foreach (["\r" => 'a carriage return', "\u{2028}" => 'U+2028', "\u{2029}" => 'U+2029'] as $char => $name) {
                $this->assertStringNotContainsString($char, $code, "{$file} holds {$name}");
            }
        }
    }

    // An error report names a line of the script by the file it came from
    // (ClientErrorController)
    public function test_each_line_of_the_script_leads_back_to_its_file(): void
    {
        $lines = explode("\n", AppBuild::script());
        $at = 1;
        foreach (AppBuild::SCRIPT as $file) {
            $this->assertNull(AppBuild::source($at), "the line naming {$file}");
            $code = explode("\n", $this->code($file));
            $count = count($code);
            foreach (array_unique([1, 2, intdiv($count, 2), $count - 1, $count]) as $k) {
                if ($k < 1) {
                    continue;
                }
                $this->assertSame([$file, $k], AppBuild::source($at + $k), "{$file}:{$k}");
                $this->assertSame($code[$k - 1], $lines[$at + $k - 1], "{$file}:{$k} is that line");
            }
            $this->assertNull(AppBuild::source($at + $count + 1), "the ; after {$file}");
            $at += $count + 2;
        }
        $this->assertNull(AppBuild::source($at), 'past the end');
        $this->assertNull(AppBuild::source(0));
    }
}

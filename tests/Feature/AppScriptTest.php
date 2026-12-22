<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\AppBuild;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

// The app's script, /js/app.js: the files it is kept in, joined, from one
// build (App\Support\AppBuild, AppScriptController)
class AppScriptTest extends TestCase
{
    use RefreshDatabase;

    private function url(string|int|null $build): string
    {
        return '/js/app.js'.($build === null ? '' : '?v='.$build);
    }

    public function test_it_is_its_files_in_order_each_after_a_line_naming_it(): void
    {
        $response = $this->get($this->url(AppBuild::id()))->assertOk();

        $this->assertSame('text/javascript; charset=utf-8', $response->headers->get('Content-Type'));
        $script = $response->getContent();
        $this->assertSame(AppBuild::script(), $script);

        $at = 0;
        foreach (AppBuild::SCRIPT as $file) {
            $line = "/* ==== {$file} ==== */\n";
            $found = strpos($script, $line.rtrim((string) file_get_contents(public_path($file)), "\n")."\n;\n", $at);
            $this->assertNotFalse($found, "{$file} is in the script whole, after its line, in its turn");
            $at = $found + 1;
        }
        // Nothing but them
        $this->assertSame(
            array_sum(array_map(fn (string $f): int => strlen("/* ==== {$f} ==== */\n".rtrim((string) file_get_contents(public_path($f)), "\n")."\n;\n"), AppBuild::SCRIPT)),
            strlen($script),
        );
    }

    // A first line of 'use strict' would make every file after it strict
    public function test_it_starts_with_a_comment_not_a_directive(): void
    {
        $this->assertStringStartsWith('/* ==== '.AppBuild::SCRIPT[0].' ==== */', AppBuild::script());
    }

    public function test_its_own_build_is_kept_for_a_year_without_a_session(): void
    {
        DB::enableQueryLog();

        // Signed out, like the files in public/ it is made of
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

    public function test_an_unchanged_script_is_not_sent_again(): void
    {
        $first = $this->get($this->url(AppBuild::id()))->assertOk();
        $etag = (string) $first->headers->get('ETag');
        $this->assertNotSame('', $etag);

        $this->get($this->url(AppBuild::id()), ['If-None-Match' => $etag])->assertStatus(304);
        $this->get($this->url(AppBuild::id()), ['If-None-Match' => '"something-else"'])->assertOk();
    }

    public function test_the_page_loads_the_script_of_its_own_build_once(): void
    {
        $listener = User::forceCreate([
            'name' => 'Pat',
            'email' => 'pat@example.com',
            'password' => bcrypt('a-long-password'),
            'email_verified_at' => now(),
        ]);
        $html = $this->actingAs($listener)->get('/')->assertOk()->getContent();

        $this->assertSame(1, substr_count($html, '/js/app.js?v='.AppBuild::id().'"></script>'));
        // None of its files on their own
        foreach (AppBuild::SCRIPT as $file) {
            $this->assertStringNotContainsString('/'.$file, $html);
        }
        // After the debug hooks it may call, before the Cloudflare source and
        // the Spotify SDK that call into it
        config(['services.cloud_music.url' => 'https://worker.example', 'services.cloud_music.token' => 'test-token']);
        $this->actingAs($listener)->get('/')->assertOk()->assertSeeInOrder([
            '/js/player-debug.js?v=', '/js/app.js?v=', '/js/cloud-music.js?v=', 'https://sdk.scdn.co/spotify-player.js',
        ], false);
    }

    public function test_a_newer_file_of_the_script_makes_a_newer_build(): void
    {
        foreach (AppBuild::SCRIPT as $file) {
            $path = public_path($file);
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
}

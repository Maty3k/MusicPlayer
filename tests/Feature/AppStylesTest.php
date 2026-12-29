<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\AppBuild;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

// The stylesheet, /css/styles.css: the files it is kept in, joined in order,
// from one build (App\Support\AppBuild, AppStylesController). What it shares
// with the app's script (AppScriptTest) is checked for both here only where
// the two could come apart.
class AppStylesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // A while after the newest file was saved: a build saved just now is never kept
        $this->travelTo(Carbon::createFromTimestamp(AppBuild::id() + 60));
    }

    private function url(string|int|null $build): string
    {
        return '/css/styles.css'.($build === null ? '' : '?v='.$build);
    }

    /** A STYLES file's rules as the stylesheet holds them: without its last newlines */
    private function code(string $file): string
    {
        return rtrim((string) file_get_contents(base_path($file)), "\n");
    }

    public function test_it_is_its_files_in_order_each_after_a_line_naming_it(): void
    {
        $response = $this->get($this->url(AppBuild::id()))->assertOk();

        $this->assertSame('text/css; charset=utf-8', $response->headers->get('Content-Type'));
        $expected = '';
        foreach (AppBuild::STYLES as $file) {
            $expected .= "/* ==== {$file} ==== */\n".$this->code($file)."\n";
        }
        $this->assertSame($expected, $response->getContent());
    }

    public function test_every_file_in_the_folder_is_in_it_once(): void
    {
        $files = array_map(fn (string $path): string => 'resources/css/'.basename($path), glob(resource_path('css/*')));

        $this->assertEqualsCanonicalizing($files, AppBuild::STYLES);
    }

    /** What is left open after some CSS: blocks, and a comment or a string */
    private static function leftOpen(string $css): string
    {
        $bare = preg_replace('~/\*.*?\*/|"(?:\\\\.|[^"\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\n])*\'~s', '', $css);
        if (str_contains($bare, '/*')) {
            return 'a comment';
        }
        if (strpbrk($bare, '"\'') !== false) {
            return 'a string';
        }
        $open = 0;
        foreach (str_split(preg_replace('~[^{}]~', '', $bare) ?: ' ') as $brace) {
            $open += ['{' => 1, '}' => -1][$brace] ?? 0;
            if ($open < 0) {
                return 'a } too many';
            }
        }

        return $open === 0 ? '' : 'a block';
    }

    // Joined, a block or a comment one file leaves open would swallow the
    // files after it, up to the next } or */
    public function test_each_file_closes_what_it_opens(): void
    {
        $this->assertSame('', self::leftOpen("/* { */ a::after { content: '}'; }"));
        $this->assertSame('a block', self::leftOpen('@media print { a { top: 0; }'));
        $this->assertSame('a } too many', self::leftOpen('a { top: 0; } } b {'));
        $this->assertSame('a comment', self::leftOpen('a { top: 0; } /* b'));
        $this->assertSame('a string', self::leftOpen("a { content: 'b; }"));

        foreach (AppBuild::STYLES as $file) {
            $this->assertSame('', self::leftOpen($this->code($file)), "{$file} leaves something open");
        }
    }

    // These count only at the very top of a stylesheet: in any file but the
    // first, a browser skips them without a word
    public function test_no_file_has_a_rule_that_only_counts_at_the_top(): void
    {
        foreach (AppBuild::STYLES as $file) {
            $this->assertDoesNotMatchRegularExpression('~^\s*@(import|charset|namespace)\b~mi', $this->code($file), $file);
        }
    }

    public function test_its_own_build_is_kept_for_a_year_without_a_session(): void
    {
        DB::enableQueryLog();

        // Signed out: the sign-in pages use it too
        $response = $this->get($this->url(AppBuild::id()))->assertOk();

        $cache = (string) $response->headers->get('Cache-Control');
        foreach (['public', 'max-age=31536000', 'immutable'] as $part) {
            $this->assertStringContainsString($part, $cache);
        }
        $this->assertFalse($response->headers->has('Set-Cookie'));
        $this->assertSame([], DB::getQueryLog());

        $etag = (string) $response->headers->get('ETag');
        $this->get($this->url(AppBuild::id()), ['If-None-Match' => $etag])->assertStatus(304);
    }

    // While a deploy rolls over, a page of one build can reach a server of
    // another: it gets this server's styles, which nobody may keep under the
    // other build's address
    #[DataProvider('otherBuilds')]
    public function test_another_builds_address_gets_these_styles_never_kept(int|string|null $build): void
    {
        $response = $this->get($this->url(is_int($build) ? AppBuild::id() + $build : $build))->assertOk();

        $this->assertSame(AppBuild::styles(), $response->getContent());
        $cache = (string) $response->headers->get('Cache-Control');
        $this->assertStringContainsString('no-store', $cache);
        $this->assertStringNotContainsString('max-age', $cache);
    }

    /** @return array<string, array{int|string|null}> */
    public static function otherBuilds(): array
    {
        return ['the one before' => [-1], 'the one after' => [1], 'not a build' => ['x'], 'none' => [null]];
    }

    // A file at its address in public/ would be served as it is, past the
    // joining and the build check
    public function test_no_file_in_public_stands_in_for_it(): void
    {
        $this->assertFileDoesNotExist(public_path('css/styles.css'));
    }

    public function test_the_player_and_the_sign_in_pages_load_it_once_for_their_build(): void
    {
        $link = '<link rel="stylesheet" href="'.url('/css/styles.css').'?v='.AppBuild::id().'">';
        $login = $this->get('/login')->assertOk()->getContent();
        $player = $this->actingAs(User::forceCreate([
            'name' => 'Pat',
            'email' => 'pat@example.com',
            'password' => bcrypt('a-long-password'),
            'email_verified_at' => now(),
        ]))->get('/')->assertOk()->getContent();

        foreach ([$login, $player] as $html) {
            $this->assertSame(1, substr_count($html, $link));
            $this->assertSame(1, substr_count($html, '/css/'));
        }
    }

    public function test_a_newer_file_of_it_makes_a_newer_build(): void
    {
        foreach (AppBuild::STYLES as $file) {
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
}

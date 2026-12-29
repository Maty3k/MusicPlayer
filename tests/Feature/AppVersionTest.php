<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\AppBuild;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\View;
use Tests\TestCase;

// The build a page belongs to and the one the server runs (script.js,
// "New versions"), and the version line people read out
class AppVersionTest extends TestCase
{
    use RefreshDatabase;

    private function listener(): User
    {
        return User::forceCreate([
            'name' => 'Pat',
            'email' => 'pat@example.com',
            'password' => bcrypt('a-long-password'),
            'email_verified_at' => now(),
        ]);
    }

    public function test_version_names_the_build_and_is_never_kept(): void
    {
        DB::enableQueryLog();

        // Signed out, like a page whose session ended: the answer, not the login page
        $response = $this->get('/version')
            ->assertOk()
            ->assertExactJson(['build' => AppBuild::id(), 'label' => AppBuild::label()]);

        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        // No session: no cookie and no database, however often pages ask
        $this->assertFalse($response->headers->has('Set-Cookie'));
        $this->assertSame([], DB::getQueryLog());
    }

    public function test_the_page_carries_its_build_and_shows_it(): void
    {
        $this->actingAs($this->listener())->get('/')
            ->assertOk()
            ->assertSee('<meta name="app-build" content="'.AppBuild::id().'">', false)
            ->assertSee('<p class="m-you-version" id="mYouVersion">Version '.AppBuild::label().'</p>', false)
            ->assertSee('<p class="settings-hint" id="settingsVersion">Version '.AppBuild::label().'</p>', false)
            ->assertSeeInOrder(['class="m-you-logout"', 'id="mYouVersion"'], false)
            ->assertSeeInOrder(['class="settings-logout-form"', 'id="settingsVersion"'], false);
    }

    // script.js shows it when a newer build can't load by itself (music on, a sheet open…)
    public function test_the_new_version_offer_starts_hidden_for_the_script_to_show(): void
    {
        $this->actingAs($this->listener())->get('/')
            ->assertOk()
            ->assertSee('<div class="app-flash app-flash-offer" id="appUpdateOffer" role="status" hidden>', false)
            ->assertSee('<span>A new version of the app is ready.</span>', false)
            ->assertSee('<button type="button" class="app-flash-btn" id="appUpdateNow">Refresh</button>', false)
            ->assertSee('<button type="button" class="app-flash-btn app-flash-btn-quiet" id="appUpdateLater">Later</button>', false)
            // Outside the page's #music-section, whose stacking would cap it
            // under the desktop side panel
            ->assertSeeInOrder(['<body>', 'id="appUpdateOffer"', '<main id="music-section">'], false);
    }

    public function test_the_label_is_the_build_as_a_utc_date(): void
    {
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/', AppBuild::label());
        $this->assertSame(gmdate('Y-m-d H:i', AppBuild::id()).' UTC', AppBuild::label());
    }

    // Every file the page loads with ?v= counts, so a deploy changing any of
    // them is noticed; the app's script is the files AppBuild::SCRIPT lists
    // (AppScriptTest), the stylesheet those in AppBuild::STYLES (AppStylesTest)
    public function test_every_versioned_file_counts_toward_the_build(): void
    {
        config(['services.cloud_music.url' => 'https://worker.example', 'services.cloud_music.token' => 'test-token']);
        $html = $this->actingAs($this->listener())->get('/')->assertOk()->getContent();

        preg_match_all('#/((?:css|js|vendor)/[^"?]+)\?v=\d+#', $html, $found);
        $this->assertEqualsCanonicalizing([...AppBuild::ASSETS, 'js/script.js', 'css/styles.css'], array_values(array_unique($found[1])));
        // The app's script and stylesheet are no files in public/ (AppScriptTest, AppStylesTest)
        $this->assertNotContains('js/script.js', AppBuild::ASSETS);
        $this->assertNotContains('css/styles.css', AppBuild::ASSETS);
    }

    // The page is kept in several templates: a deploy that changes only a
    // window, say, has to be noticed too
    public function test_every_template_of_the_page_counts_toward_the_build(): void
    {
        $used = [];
        View::composer('*', function ($view) use (&$used) {
            $used[] = realpath($view->getPath());
        });
        // With the one window that isn't always there: a new member's card
        $this->actingAs($this->listener())
            ->withSession(['member_card' => ['number' => '0001', 'pin' => '123456']])
            ->get('/')->assertOk()->assertSee('id="memberWelcomeModal"', false);

        $folder = resource_path('views/music');
        $kept = array_map(realpath(...), [...glob("$folder/*.blade.php"), ...glob("$folder/*/*.blade.php")]);
        $this->assertContains(realpath("$folder/windows/settings.blade.php"), $kept);
        // Every template is used, and the page uses no others
        $this->assertEqualsCanonicalizing($kept, array_values(array_unique($used)));

        foreach ($used as $path) {
            $was = filemtime($path);
            $later = AppBuild::id() + 60;
            try {
                touch($path, $later);
                clearstatcache();
                $this->assertSame($later, AppBuild::id(), $path);
            } finally {
                touch($path, $was);
                clearstatcache();
            }
        }
    }

    public function test_a_newer_file_makes_a_newer_build(): void
    {
        $file = public_path('js/player-debug.js');
        $was = filemtime($file);
        $later = AppBuild::id() + 60;
        try {
            touch($file, $later);
            clearstatcache();
            $this->assertSame($later, AppBuild::id());
        } finally {
            touch($file, $was);
            clearstatcache();
        }
    }
}

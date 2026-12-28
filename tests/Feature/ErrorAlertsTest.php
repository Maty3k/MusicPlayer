<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\AppBuild;
use App\Support\ErrorAlerts;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;
use RuntimeException;
use Tests\TestCase;

class ErrorAlertsTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<int, array{to: string, subject: string, body: string}> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        config(['services.error_alerts.to' => 'maintainer@example.com']);
        Event::listen(MessageSending::class, function (MessageSending $e) {
            $this->sent[] = [
                'to' => $e->message->getTo()[0]->getAddress(),
                'subject' => (string) $e->message->getSubject(),
                'body' => (string) $e->message->getTextBody(),
            ];
        });
        Route::middleware('web')->get('/_test/boom/{secret?}', function () {
            throw new RuntimeException('The turntable fell over');
        });
        Route::middleware('web')->post('/_test/invalid', function (Request $r) {
            $r->validate(['name' => 'required']);
        });
    }

    private function user(): User
    {
        return User::forceCreate([
            'name' => 'Listener',
            'email' => uniqid().'@example.com',
            'password' => bcrypt('secret-password'),
            'email_verified_at' => now(),
        ]);
    }

    public function test_a_server_error_is_emailed_once_an_hour_and_logged_every_time(): void
    {
        Log::spy();
        $this->get('/_test/boom')->assertStatus(500);
        $this->get('/_test/boom')->assertStatus(500);

        $this->assertCount(1, $this->sent);
        $mail = $this->sent[0];
        $this->assertSame('maintainer@example.com', $mail['to']);
        $this->assertStringContainsString('RuntimeException: The turntable fell over', $mail['subject']);
        $this->assertStringContainsString('Where: tests/Feature/ErrorAlertsTest.php:', $mail['body']);
        $this->assertStringContainsString('Request: GET _test/boom', $mail['body']);
        $this->assertStringContainsString('Trace:', $mail['body']);
        Log::shouldHaveReceived('error')->twice();

        // An hour later the same error is emailed again
        $this->travel(ErrorAlerts::QUIET_SECONDS + 1)->seconds();
        $this->get('/_test/boom')->assertStatus(500);
        $this->assertCount(2, $this->sent);
    }

    public function test_a_secret_in_the_path_stays_out_of_the_email(): void
    {
        $this->get('/_test/boom/'.str_repeat('a1b2', 10))->assertStatus(500);

        $this->assertStringContainsString('Request: GET _test/boom/…', $this->sent[0]['body']);
        $this->assertStringNotContainsString('a1b2a1b2', $this->sent[0]['body']);
    }

    public function test_errors_laravel_does_not_report_are_not_emailed(): void
    {
        $this->post('/_test/invalid')->assertSessionHasErrors('name');
        $this->get('/no-such-page-here')->assertNotFound();

        $this->assertCount(0, $this->sent);
    }

    public function test_nothing_is_emailed_without_an_address(): void
    {
        config(['services.error_alerts.to' => null]);
        $this->get('/_test/boom')->assertStatus(500);

        $this->assertCount(0, $this->sent);
    }

    public function test_a_failing_mailer_is_logged_and_does_not_loop(): void
    {
        Event::listen(MessageSending::class, function () {
            throw new RuntimeException('Resend is down');
        });
        Log::spy();

        $this->get('/_test/boom')->assertStatus(500);

        Log::shouldHaveReceived('warning')->withArgs(fn ($msg, $ctx) => $msg === 'Could not email an error alert' && $ctx['error'] === 'Resend is down')->once();
    }

    public function test_a_browser_error_is_trimmed_logged_and_emailed(): void
    {
        Log::spy();
        $user = $this->user();
        $this->actingAs($user)->postJson('/client-error', [
            'message' => "TypeError: Cannot read properties of null (reading 'play')".str_repeat('!', 900),
            'source' => url('/js/script.js?v=123'),
            'line' => 4153,
            'column' => 12,
            'stack' => "TypeError: …\n    at switchSong (".url('/js/script.js').':4153:12)',
            'page' => url('/'),
        ])->assertNoContent();

        $this->assertCount(1, $this->sent);
        $mail = $this->sent[0];
        $this->assertStringContainsString("Browser: TypeError: Cannot read properties of null (reading 'play')", $mail['subject']);
        $this->assertStringContainsString('Where: /js/script.js:4153:12', $mail['body']);
        $this->assertStringContainsString('User: '.$user->id, $mail['body']);
        $this->assertStringContainsString('at switchSong', $mail['body']);
        // Cut to 500 characters
        $this->assertStringNotContainsString(str_repeat('!', 600), $mail['body']);
        Log::shouldHaveReceived('warning')->withArgs(fn ($msg) => str_starts_with($msg, 'Browser error: TypeError'))->once();

        // The same error again within the hour: logged, not emailed
        $this->actingAs($user)->postJson('/client-error', [
            'message' => "TypeError: Cannot read properties of null (reading 'play')".str_repeat('!', 900),
            'source' => url('/js/script.js?v=124'), 'line' => 4153, 'column' => 12,
        ])->assertNoContent();
        $this->assertCount(1, $this->sent);
    }

    // The app's script is several files joined (AppBuild::SCRIPT): a place
    // in this build's script is named by its file and line
    public function test_a_place_in_the_apps_script_is_named_by_its_file(): void
    {
        $file = 'resources/js/script.js'; // there are files before it, and one after
        $code = explode("\n", (string) file_get_contents(base_path($file)));
        $declared = array_key_first(array_filter($code, fn (string $l): bool => str_contains($l, 'function switchSong(')));
        $this->assertNotNull($declared, "{$file} declares switchSong");
        $k = 1 + $declared;
        $n = 1 + (int) array_search($code[$k - 1], explode("\n", AppBuild::script()), true);
        $this->assertSame([$file, $k], AppBuild::source($n));

        $build = AppBuild::id();
        $ours = url('/js/script.js?v='.$build);
        $theirs = url('/js/script.js?v=1');
        $elsewhere = "https://cdn.other.example/js/script.js?v={$build}";
        $listener = $this->user();
        $report = fn (string $source, int $line, int $column, string $stack = '') => $this->actingAs($listener)->postJson('/client-error', [
            'message' => 'TypeError: song is undefined',
            'source' => $source, 'line' => $line, 'column' => $column, 'stack' => $stack,
            'page' => url('/'),
        ])->assertNoContent();

        $report($ours, $n, 9, "TypeError: song is undefined\n    at switchSong ({$ours}:{$n}:9)\n    at {$theirs}:{$n}:9\n    at {$elsewhere}:{$n}:9");
        $this->assertCount(1, $this->sent);
        $body = $this->sent[0]['body'];
        $this->assertStringContainsString("Where: {$file}:{$k}:9", $body);
        $this->assertStringContainsString("at switchSong ({$file}:{$k}:9)", $body);
        // Another build's place can't be told, nor another site's: they stay as they came
        $this->assertStringContainsString("at {$theirs}:{$n}:9", $body);
        $this->assertStringContainsString("at {$elsewhere}:{$n}:9", $body);

        // Only the app's script, and only on this site, is mapped
        $report(url('/js/cloud-music.js?v='.$build), 50, 3);
        $this->assertCount(2, $this->sent);
        $this->assertStringContainsString('Where: /js/cloud-music.js:50:3', $this->sent[1]['body']);
        $report($elsewhere, $n, 9);
        $this->assertCount(3, $this->sent);
        $this->assertStringContainsString("Where: cdn.other.example:{$n}:9", $this->sent[2]['body']);
    }

    public function test_another_sites_address_is_kept_as_its_host_only(): void
    {
        $this->actingAs($this->user())->postJson('/client-error', [
            'message' => 'Something broke',
            'source' => 'https://evil.example/steal?token=abc',
            'page' => 'https://evil.example/page',
        ])->assertNoContent();

        $this->assertStringContainsString('Where: evil.example:0:0', $this->sent[0]['body']);
        $this->assertStringNotContainsString('token=abc', $this->sent[0]['body']);
    }

    public function test_an_empty_browser_report_is_ignored(): void
    {
        $this->actingAs($this->user())->postJson('/client-error', ['message' => '   '])->assertNoContent();

        $this->assertCount(0, $this->sent);
    }

    public function test_browser_reports_need_a_signed_in_user_and_are_throttled(): void
    {
        // Signed out: sent to the login page, nothing logged or emailed
        Log::spy();
        $this->postJson('/client-error', ['message' => 'x'])->assertRedirect('/login');
        Log::shouldNotHaveReceived('warning');
        $this->assertCount(0, $this->sent);

        $user = $this->user();
        for ($i = 0; $i < 20; $i++) {
            $this->actingAs($user)->postJson('/client-error', ['message' => "error $i"])->assertNoContent();
        }
        $this->actingAs($user)->postJson('/client-error', ['message' => 'one too many'])->assertTooManyRequests();
    }
}

<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * "Continue with Spotify" finds an account by /v1/me's account_id, which
 * Spotify says never changes and is the one to link accounts by
 * (developer.spotify.com, Spotify URIs and IDs), rather than the user id.
 */
class SpotifyAccountIdTest extends TestCase
{
    use RefreshDatabase;

    /** What Spotify's /v1/me says (spotifySays) */
    private array $me = [];

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.spotify.client_id' => 'client-id',
            'services.spotify.client_secret' => 'client-secret',
            'services.spotify.redirect_uri' => 'http://localhost/spotify?action=callback',
        ]);
        // One fake, answering what the test last said: a later Http::fake
        // wouldn't take over from an earlier one
        Http::fake([
            'accounts.spotify.com/*' => Http::response(['access_token' => 'user-token', 'refresh_token' => 'refresh-token', 'expires_in' => 3600]),
            'api.spotify.com/v1/me' => fn () => Http::response($this->me + ['display_name' => 'Matei']),
        ]);
    }

    /** Spotify's answer from /v1/me, for the callbacks after it */
    private function spotifySays(array $me): void
    {
        $this->me = $me;
    }

    /** The OAuth callback, with a state that matches the session */
    private function hitCallback(string $flow = 'login')
    {
        return $this->withSession(['spotify_state' => 'state-123', 'spotify_flow' => $flow])
            ->get('/spotify?action=callback&code=auth-code&state=state-123');
    }

    private function signIn(array $me): User
    {
        $this->spotifySays($me);
        $this->hitCallback()->assertRedirect('/?spotify=signed-in');
        $user = auth()->user();
        auth()->logout();

        return $user->fresh();
    }

    private function linked(?string $userId, ?string $accountId): User
    {
        return User::forceCreate(['name' => 'Linked', 'password' => bcrypt('x'),
            'spotify_user_id' => $userId, 'spotify_account_id' => $accountId]);
    }

    public function test_a_first_sign_in_keeps_both_ids(): void
    {
        $user = $this->signIn(['id' => 'spotify-matei', 'account_id' => 'aB3dE5fG7h']);

        $this->assertSame('spotify-matei', $user->spotify_user_id);
        $this->assertSame('aB3dE5fG7h', $user->spotify_account_id);
    }

    public function test_the_account_is_found_by_its_account_id_when_the_user_id_has_changed(): void
    {
        $linked = $this->linked('old-user-id', 'acc-1');

        $user = $this->signIn(['id' => 'new-user-id', 'account_id' => 'acc-1']);

        $this->assertTrue($user->is($linked));
        $this->assertSame(1, User::count());
        $this->assertSame('new-user-id', $user->spotify_user_id);
    }

    public function test_an_account_linked_before_keeps_the_account_id_from_its_next_sign_in(): void
    {
        $linked = $this->linked('spotify-matei', null);

        $this->assertTrue($this->signIn(['id' => 'spotify-matei', 'account_id' => 'acc-1'])->is($linked));
        $this->assertSame('acc-1', $linked->fresh()->spotify_account_id);
        // From then on its account id finds it, whatever its user id
        $this->assertTrue($this->signIn(['id' => 'renamed', 'account_id' => 'acc-1'])->is($linked));
        $this->assertSame(1, User::count());
    }

    public function test_a_user_id_linked_with_another_account_id_is_another_spotify_accounts(): void
    {
        $other = $this->linked('spotify-matei', 'acc-other');

        // Not the account linked with the other account id: a new one, which
        // can't hold the user id the other still holds
        $user = $this->signIn(['id' => 'spotify-matei', 'account_id' => 'acc-1']);
        $this->assertFalse($user->is($other));
        $this->assertSame('acc-1', $user->spotify_account_id);
        $this->assertNull($user->spotify_user_id);
        $this->assertSame(['spotify-matei', 'acc-other'], [$other->fresh()->spotify_user_id, $other->fresh()->spotify_account_id]);

        // It signs in by its account id, uses the player without an email,
        // and Settings says it signs in with Spotify
        $this->assertTrue($this->signIn(['id' => 'spotify-matei', 'account_id' => 'acc-1'])->is($user));
        $this->assertSame(2, User::count());
        $this->assertTrue($user->hasVerifiedEmail());
        $this->actingAs($user)->get('/')->assertOk()->assertSee('Signed in with Spotify');
    }

    public function test_with_no_account_id_from_spotify_the_user_id_decides_as_before(): void
    {
        $linked = $this->linked('spotify-matei', 'acc-1');

        $this->assertTrue($this->signIn(['id' => 'spotify-matei'])->is($linked));
        // An account id this server can't keep is taken as none
        $this->assertTrue($this->signIn(['id' => 'spotify-matei', 'account_id' => str_repeat('a', 65)])->is($linked));
        $this->assertTrue($this->signIn(['id' => 'spotify-matei', 'account_id' => ['acc-2']])->is($linked));
        $this->assertSame(1, User::count());
        $this->assertSame('acc-1', $linked->fresh()->spotify_account_id);
    }

    public function test_connecting_keeps_the_account_id_and_cannot_take_one_linked_elsewhere(): void
    {
        $first = User::forceCreate(['name' => 'First', 'email' => 'first@example.com', 'password' => bcrypt('x'), 'email_verified_at' => now()]);
        $this->spotifySays(['id' => 'spotify-matei', 'account_id' => 'acc-1']);
        $this->actingAs($first)->hitCallback('connect')->assertRedirect('/?spotify=connected');
        $this->assertSame(['spotify-matei', 'acc-1'], [$first->fresh()->spotify_user_id, $first->fresh()->spotify_account_id]);

        // The same Spotify account, its user id changed since, connected to
        // another account here: a link for playing through Spotify, not a
        // sign-in, which stays the first's
        $second = User::forceCreate(['name' => 'Second', 'email' => 'second@example.com', 'password' => bcrypt('x'), 'email_verified_at' => now()]);
        $this->spotifySays(['id' => 'renamed', 'account_id' => 'acc-1']);
        $this->actingAs($second)->hitCallback('connect')->assertRedirect('/?spotify=connected');
        $second = $second->fresh();
        $this->assertSame([null, null], [$second->spotify_user_id, $second->spotify_account_id]);
        $this->assertTrue($second->hasLinkedSpotify());
        $this->assertSame('acc-1', $first->fresh()->spotify_account_id);
    }
}

<?php

namespace Tests\Feature;

use App\Models\User;
use App\Socialite\NikniqProvider;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\User as SocialiteUser;
use Mockery;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SocialiteLoginTest extends TestCase
{
    use RefreshDatabase;

    /**
     * @return array<string, array{string, string}>
     */
    public static function providers(): array
    {
        return [
            'google' => ['google', 'google_id'],
            'nikniq' => ['nikniq', 'nikniq_id'],
        ];
    }

    #[DataProvider('providers')]
    public function test_redirect_explains_when_provider_is_not_configured(string $provider): void
    {
        config(["services.{$provider}.client_id" => null]);

        $this->get(route('social.redirect', $provider))
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors('email');
    }

    #[DataProvider('providers')]
    public function test_redirect_goes_to_provider_when_configured(string $provider): void
    {
        config([
            "services.{$provider}.client_id" => 'client',
            "services.{$provider}.client_secret" => 'secret',
            'services.nikniq.base_url' => 'https://auth.nikniq.test',
        ]);

        $location = $this->get(route('social.redirect', $provider))->assertRedirect()->headers->get('Location');

        $this->assertStringContainsString('client_id=client', $location);
        if ($provider === 'nikniq') {
            $this->assertStringStartsWith('https://auth.nikniq.test/oauth/authorize', $location);
            $this->assertStringContainsString('code_challenge_method=S256', $location);
        } else {
            $this->assertStringContainsString('prompt=select_account', $location);
        }
    }

    #[DataProvider('providers')]
    public function test_callback_creates_and_logs_in_user(string $provider, string $column): void
    {
        $this->mockSocialUser($provider, ['id' => 'abc123', 'name' => 'Social Sam', 'email' => 'sam@example.com', 'avatar' => 'https://img.test/a.png']);

        $this->get(route('social.callback', $provider))->assertRedirect(route('home'));

        $user = User::where('email', 'sam@example.com')->firstOrFail();
        $this->assertSame('abc123', $user->{$column});
        $this->assertNull($user->password);
        $this->assertAuthenticatedAs($user);
    }

    public function test_callback_links_existing_account_by_verified_email(): void
    {
        $existing = User::factory()->create(['email' => 'sam@example.com']);
        $this->mockSocialUser('google', ['id' => 'g-1', 'name' => 'Sam', 'email' => 'sam@example.com', 'avatar' => null], ['email_verified' => true]);

        $this->get(route('social.callback', 'google'))->assertRedirect(route('home'));

        $this->assertSame('g-1', $existing->fresh()->google_id);
        $this->assertSame(1, User::count());
        $this->assertAuthenticatedAs($existing);
    }

    #[DataProvider('providers')]
    public function test_callback_refuses_to_link_existing_account_by_unverified_email(string $provider, string $column): void
    {
        $existing = User::factory()->create(['email' => 'sam@example.com']);
        $this->mockSocialUser($provider, ['id' => 'x-1', 'name' => 'Mallory', 'email' => 'sam@example.com', 'avatar' => null], ['email_verified' => false]);

        $this->get(route('social.callback', $provider))
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors('email');

        $this->assertNull($existing->fresh()->{$column});
        $this->assertGuest();
    }

    public function test_callback_handles_cancelled_consent(): void
    {
        $this->get(route('social.callback', ['provider' => 'google', 'error' => 'access_denied']))
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors(['email' => 'Google sign-in was cancelled.']);
        $this->assertGuest();
    }

    public function test_social_buttons_only_show_configured_providers(): void
    {
        config(['services.google.client_id' => 'id', 'services.google.client_secret' => 'secret', 'services.nikniq.client_id' => null]);

        $this->get(route('login'))
            ->assertSee(route('social.redirect', 'google'))
            ->assertDontSee(route('social.redirect', 'nikniq'));
    }

    public function test_unknown_provider_is_not_found(): void
    {
        $this->get('/auth/facebook/redirect')->assertNotFound();
    }

    public function test_nikniq_driver_is_registered(): void
    {
        config(['services.nikniq.client_id' => 'x', 'services.nikniq.client_secret' => 'y']);

        $this->assertInstanceOf(NikniqProvider::class, Socialite::driver('nikniq'));
    }

    /**
     * @param  array{id: string, name: string, email: string, avatar: ?string}  $attributes
     * @param  array<string, mixed>  $raw
     */
    private function mockSocialUser(string $provider, array $attributes, array $raw = []): void
    {
        $socialUser = (new SocialiteUser)->setRaw($raw)->map($attributes + ['nickname' => null]);

        $driver = Mockery::mock();
        $driver->shouldReceive('user')->andReturn($socialUser);
        Socialite::shouldReceive('driver')->with($provider)->andReturn($driver);
    }
}

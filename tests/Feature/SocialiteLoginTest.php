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

    public function test_callback_links_existing_account_by_email(): void
    {
        $existing = User::factory()->create(['email' => 'sam@example.com']);
        $this->mockSocialUser('google', ['id' => 'g-1', 'name' => 'Sam', 'email' => 'sam@example.com', 'avatar' => null]);

        $this->get(route('social.callback', 'google'))->assertRedirect(route('home'));

        $this->assertSame('g-1', $existing->fresh()->google_id);
        $this->assertSame(1, User::count());
        $this->assertAuthenticatedAs($existing);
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
     */
    private function mockSocialUser(string $provider, array $attributes): void
    {
        $socialUser = (new SocialiteUser)->map($attributes + ['nickname' => null]);

        $driver = Mockery::mock();
        $driver->shouldReceive('user')->andReturn($socialUser);
        Socialite::shouldReceive('driver')->with($provider)->andReturn($driver);
    }
}

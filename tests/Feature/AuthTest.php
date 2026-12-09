<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AuthTest extends TestCase
{
    use RefreshDatabase;

    public function test_game_page_shows_menu_and_footer(): void
    {
        $this->get(route('home'))
            ->assertOk()
            ->assertSee('Leaderboard')
            ->assertSee('Register')
            ->assertSee('A NikniQ game');
    }

    public function test_login_and_register_pages_render_with_social_buttons(): void
    {
        config([
            'services.google.client_id' => 'g', 'services.google.client_secret' => 's',
            'services.nikniq.client_id' => 'n', 'services.nikniq.client_secret' => 's',
        ]);

        $this->get(route('login'))->assertOk()->assertSee('Google')->assertSee('NikniQ');
        $this->get(route('register'))->assertOk()->assertSee('Create account');
    }

    public function test_user_can_register(): void
    {
        $this->post(route('register'), [
            'name' => 'Player One',
            'email' => 'player@example.com',
            'password' => 'secret-password',
            'password_confirmation' => 'secret-password',
        ])->assertRedirect(route('home'));

        $this->assertAuthenticated();
        $this->assertDatabaseHas('users', ['email' => 'player@example.com']);
    }

    public function test_user_can_log_in_and_out(): void
    {
        $user = User::factory()->create();

        $this->post(route('login'), ['email' => $user->email, 'password' => 'password'])
            ->assertRedirect(route('home'));
        $this->assertAuthenticatedAs($user);

        $this->get(route('home'))->assertSee($user->name)->assertSee('Log out');

        $this->post(route('logout'))->assertRedirect(route('home'));
        $this->assertGuest();
    }

    public function test_login_fails_with_wrong_password(): void
    {
        $user = User::factory()->create();

        $this->from(route('login'))
            ->post(route('login'), ['email' => $user->email, 'password' => 'wrong'])
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors('email');
        $this->assertGuest();
    }
}

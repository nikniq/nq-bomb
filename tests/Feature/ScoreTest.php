<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ScoreTest extends TestCase
{
    use RefreshDatabase;

    public function test_guest_cannot_submit_score(): void
    {
        $this->postJson(route('scores.store'), ['score' => 100, 'level' => 1])->assertUnauthorized();
    }

    public function test_score_only_replaces_a_lower_best(): void
    {
        $user = User::factory()->create(['best_score' => 500, 'best_level' => 2]);

        $this->actingAs($user)->postJson(route('scores.store'), ['score' => 300, 'level' => 1])
            ->assertOk()->assertJson(['best_score' => 500]);

        $this->actingAs($user)->postJson(route('scores.store'), ['score' => 900, 'level' => 4])
            ->assertOk()->assertJson(['best_score' => 900]);

        $this->assertSame(4, $user->fresh()->best_level);
    }

    public function test_score_is_validated(): void
    {
        $this->actingAs(User::factory()->create())
            ->postJson(route('scores.store'), ['score' => -5, 'level' => 0])
            ->assertUnprocessable()->assertJsonValidationErrors(['score', 'level']);
    }

    public function test_leaderboard_lists_players_by_best_score(): void
    {
        User::factory()->create(['name' => 'Low Larry', 'best_score' => 100]);
        User::factory()->create(['name' => 'High Hana', 'best_score' => 9000]);
        User::factory()->create(['name' => 'Zero Zed', 'best_score' => 0]);

        $this->get(route('leaderboard'))
            ->assertOk()
            ->assertSeeInOrder(['High Hana', 'Low Larry'])
            ->assertDontSee('Zero Zed');
    }
}

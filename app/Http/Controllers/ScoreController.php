<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class ScoreController extends Controller
{
    /**
     * Show the top players.
     */
    public function index(): View
    {
        $players = User::where('best_score', '>', 0)
            ->orderByDesc('best_score')
            ->limit(50)
            ->get(['id', 'name', 'avatar', 'best_score', 'best_level']);

        return view('leaderboard', ['players' => $players]);
    }

    /**
     * Record a finished game for the signed-in user, keeping their best.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'score' => ['required', 'integer', 'min:0', 'max:10000000'],
            'level' => ['required', 'integer', 'min:1', 'max:999'],
        ]);

        $user = $request->user();

        if ($validated['score'] > $user->best_score) {
            $user->forceFill([
                'best_score' => $validated['score'],
                'best_level' => $validated['level'],
            ])->save();
        }

        return response()->json(['best_score' => $user->best_score]);
    }
}

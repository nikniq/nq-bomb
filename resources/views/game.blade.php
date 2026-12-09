@extends('layouts.app')

@section('content')
    <div class="game-wrap">
        <div id="hud">
            <span>Level <b id="level">1</b></span>
            <span>Lives <b id="lives">3</b></span>
            <span>Score <b id="score">0</b></span>
            <span>Bombs <b id="bombs">1</b></span>
            <span>Fire <b id="fire">2</b></span>
            <span>Power <b id="powers">–</b></span>
            <span>Time <b id="time">3:00</b></span>
            <span>Best <b id="best">{{ auth()->user()?->best_score ?? 0 }}</b></span>
            <button id="mute" aria-label="Toggle sound">🔊</button>
        </div>
        <div id="stage">
            <canvas id="game" width="780" height="660"></canvas>
            <div id="overlay">
                <h2 id="overlay-title">NQ Bomb</h2>
                <p id="overlay-text">Clear every enemy, then find the hidden exit. New worlds every 4 levels, a boss every 5th. Chain kills for combos, grab coins, and freeze enemies with ❄️. Watch for portals and splitting slimes!</p>
                <button id="start" class="btn btn-primary">Press Enter / Tap to start</button>
                <button id="daily" class="btn">📅 Daily challenge</button>
                @guest
                    <p class="overlay-note"><a href="{{ route('login') }}">Log in</a> to save your score to the leaderboard.</p>
                @endguest
            </div>
        </div>
        <p class="help">Move: Arrow keys / WASD &nbsp;·&nbsp; Bomb: Space &nbsp;·&nbsp; Detonate (remote): X / Shift &nbsp;·&nbsp; Pause: P &nbsp;·&nbsp; Mute: M &nbsp;·&nbsp; Gamepad supported</p>
        <div id="touch">
            <div class="pad">
                <button data-dir="up">▲</button>
                <button data-dir="left">◀</button>
                <button data-dir="down">▼</button>
                <button data-dir="right">▶</button>
            </div>
            <div class="actions">
                <button id="tdet" aria-label="Detonate">📡</button>
                <button id="tbomb" aria-label="Drop bomb">💣</button>
            </div>
        </div>
    </div>
@endsection

@push('scripts')
    <script>
        window.NQBOMB = @json([
            'scoreUrl' => auth()->check() ? route('scores.store') : null,
            'best' => auth()->user()?->best_score,
        ]);
    </script>
    <script src="{{ asset('js/bomb.js') }}?v={{ filemtime(public_path('js/bomb.js')) }}"></script>
@endpush

@extends('layouts.app')

@section('title', 'Leaderboard')

@section('content')
    <div class="card">
        <h1>🏆 Leaderboard</h1>
        @if ($players->isEmpty())
            <p class="muted">No scores yet. <a href="{{ route('home') }}">Be the first!</a></p>
        @else
            <table class="board">
                <thead><tr><th>#</th><th>Player</th><th>Level</th><th class="num">Score</th></tr></thead>
                <tbody>
                    @foreach ($players as $player)
                        <tr @class(['me' => auth()->id() === $player->id])>
                            <td class="rank">{{ $loop->iteration }}</td>
                            <td class="who">
                                @if ($player->avatar)
                                    <img src="{{ $player->avatar }}" alt="" class="avatar" referrerpolicy="no-referrer">
                                @endif
                                {{ $player->name }}
                            </td>
                            <td>{{ $player->best_level }}</td>
                            <td class="num">{{ number_format($player->best_score) }}</td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
        @endif
        @guest
            <p class="muted"><a href="{{ route('login') }}">Log in</a> or <a href="{{ route('register') }}">register</a> to get on the board.</p>
        @endguest
    </div>
@endsection

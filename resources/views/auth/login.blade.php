@extends('layouts.app')

@section('title', 'Log in')

@section('content')
    <div class="card auth-card">
        <h1>Welcome back</h1>
        <p class="muted">Log in to save your scores to the leaderboard.</p>

        <form method="POST" action="{{ route('login') }}" class="form">
            @csrf
            <label>Email
                <input type="email" name="email" value="{{ old('email') }}" required autofocus autocomplete="email">
            </label>
            @error('email') <p class="error">{{ $message }}</p> @enderror

            <label>Password
                <input type="password" name="password" required autocomplete="current-password">
            </label>
            @error('password') <p class="error">{{ $message }}</p> @enderror

            <label class="check"><input type="checkbox" name="remember"> Remember me</label>
            <button type="submit" class="btn btn-primary btn-block">Log in</button>
        </form>

        @include('partials.social-buttons')

        <p class="muted center">New here? <a href="{{ route('register') }}">Create an account</a></p>
    </div>
@endsection

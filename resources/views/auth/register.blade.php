@extends('layouts.app')

@section('title', 'Register')

@section('content')
    <div class="card auth-card">
        <h1>Create account</h1>
        <p class="muted">Join to track your best runs and climb the leaderboard.</p>

        <form method="POST" action="{{ route('register') }}" class="form">
            @csrf
            <label>Name
                <input type="text" name="name" value="{{ old('name') }}" required autofocus autocomplete="name" maxlength="255">
            </label>
            @error('name') <p class="error">{{ $message }}</p> @enderror

            <label>Email
                <input type="email" name="email" value="{{ old('email') }}" required autocomplete="email">
            </label>
            @error('email') <p class="error">{{ $message }}</p> @enderror

            <label>Password
                <input type="password" name="password" required autocomplete="new-password">
            </label>
            @error('password') <p class="error">{{ $message }}</p> @enderror

            <label>Confirm password
                <input type="password" name="password_confirmation" required autocomplete="new-password">
            </label>

            <button type="submit" class="btn btn-primary btn-block">Register</button>
        </form>

        @include('partials.social-buttons')

        <p class="muted center">Already have an account? <a href="{{ route('login') }}">Log in</a></p>
    </div>
@endsection

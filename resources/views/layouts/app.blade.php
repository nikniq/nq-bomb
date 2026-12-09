<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>@hasSection('title')@yield('title') · @endif NQ Bomb</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Inter:wght@400;600;700&display=swap">
    <link rel="stylesheet" href="{{ asset('css/bomb.css') }}?v={{ filemtime(public_path('css/bomb.css')) }}">
</head>
<body>
    <nav class="topbar">
        <div class="topbar-inner">
            <a href="{{ route('home') }}" class="brand">💣 NQ&nbsp;Bomb</a>
            <input type="checkbox" id="nav-toggle" class="nav-toggle" aria-label="Toggle menu">
            <label for="nav-toggle" class="nav-burger" aria-hidden="true"><span></span></label>
            <div class="nav-links">
                <a href="{{ route('home') }}" @class(['active' => request()->routeIs('home')])>Play</a>
                <a href="{{ route('leaderboard') }}" @class(['active' => request()->routeIs('leaderboard')])>Leaderboard</a>
                @auth
                    <span class="nav-user">
                        @if (auth()->user()->avatar)
                            <img src="{{ auth()->user()->avatar }}" alt="" class="avatar" referrerpolicy="no-referrer">
                        @endif
                        {{ auth()->user()->name }}
                    </span>
                    <form method="POST" action="{{ route('logout') }}">
                        @csrf
                        <button type="submit" class="btn btn-ghost">Log out</button>
                    </form>
                @else
                    <a href="{{ route('login') }}" @class(['active' => request()->routeIs('login')])>Log in</a>
                    <a href="{{ route('register') }}" class="btn btn-primary">Register</a>
                @endauth
            </div>
        </div>
    </nav>

    <main class="page">
        @if (session('status'))
            <div class="flash" role="status">{{ session('status') }}</div>
        @endif
        @yield('content')
    </main>

    <footer class="footer">
        <div class="footer-inner">
            <span>© {{ date('Y') }} NQ Bomb · A NikniQ game</span>
            <span class="footer-links">
                <a href="{{ route('home') }}">Play</a>
                <a href="{{ route('leaderboard') }}">Leaderboard</a>
                <a href="https://nikniq.com" rel="noopener">nikniq.com</a>
            </span>
        </div>
    </footer>
    @stack('scripts')
</body>
</html>

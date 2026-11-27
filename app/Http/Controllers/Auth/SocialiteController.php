<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Facades\Auth;
use Laravel\Socialite\Facades\Socialite;
use Symfony\Component\HttpFoundation\RedirectResponse as SymfonyRedirectResponse;
use Throwable;

class SocialiteController extends Controller
{
    /**
     * Supported OAuth providers mapped to their user id column.
     *
     * @var array<string, string>
     */
    public const PROVIDERS = [
        'google' => 'google_id',
        'nikniq' => 'nikniq_id',
    ];

    /**
     * Redirect the user to the provider's consent screen.
     */
    public function redirect(string $provider): SymfonyRedirectResponse
    {
        if (blank(config("services.{$provider}.client_id"))) {
            return redirect()->route('login')->withErrors([
                'email' => ucfirst($provider).' sign-in is not configured yet.',
            ]);
        }

        return Socialite::driver($provider)->redirect();
    }

    /**
     * Handle the provider callback, then find, link or create the user.
     */
    public function callback(string $provider): RedirectResponse
    {
        try {
            $socialUser = Socialite::driver($provider)->user();
        } catch (Throwable $exception) {
            report($exception);

            return redirect()->route('login')->withErrors([
                'email' => 'Could not sign you in with '.ucfirst($provider).'. Please try again.',
            ]);
        }

        $idColumn = self::PROVIDERS[$provider];

        $user = User::where($idColumn, $socialUser->getId())->first()
            ?? ($socialUser->getEmail() ? User::where('email', $socialUser->getEmail())->first() : null)
            ?? new User([
                'name' => $socialUser->getName() ?: $socialUser->getNickname() ?: 'Player',
                'email' => $socialUser->getEmail() ?: $provider.'-'.$socialUser->getId().'@users.noreply',
            ]);

        $user->forceFill([
            $idColumn => $socialUser->getId(),
            'avatar' => $socialUser->getAvatar() ?: $user->avatar,
            'email_verified_at' => $user->email_verified_at ?? ($socialUser->getEmail() ? now() : null),
        ])->save();

        Auth::login($user, remember: true);
        session()->regenerate();

        return redirect()->intended(route('home'));
    }
}

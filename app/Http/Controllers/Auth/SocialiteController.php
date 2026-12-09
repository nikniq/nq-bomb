<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Laravel\Socialite\Contracts\User as SocialUser;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\InvalidStateException;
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
     * Display names for the providers.
     *
     * @var array<string, string>
     */
    public const LABELS = [
        'google' => 'Google',
        'nikniq' => 'NikniQ',
    ];

    /**
     * Providers that have credentials configured.
     *
     * @return list<string>
     */
    public static function enabledProviders(): array
    {
        return array_values(array_filter(
            array_keys(self::PROVIDERS),
            fn (string $provider): bool => filled(config("services.{$provider}.client_id")) && filled(config("services.{$provider}.client_secret")),
        ));
    }

    /**
     * Redirect the user to the provider's consent screen.
     */
    public function redirect(string $provider): SymfonyRedirectResponse
    {
        if (! in_array($provider, self::enabledProviders(), true)) {
            return $this->failed(self::LABELS[$provider].' sign-in is not configured yet.');
        }

        $driver = Socialite::driver($provider);

        if ($provider === 'google') {
            $driver->scopes(['openid', 'email', 'profile'])->with(['prompt' => 'select_account']);
        }

        return $driver->redirect();
    }

    /**
     * Handle the provider callback, then find, link or create the user.
     */
    public function callback(Request $request, string $provider): RedirectResponse
    {
        $label = self::LABELS[$provider];

        if ($request->filled('error')) {
            return $this->failed($request->query('error') === 'access_denied'
                ? "{$label} sign-in was cancelled."
                : "{$label} reported an error. Please try again.");
        }

        try {
            $socialUser = Socialite::driver($provider)->user();
        } catch (InvalidStateException) {
            return $this->failed('Your sign-in session expired. Please try again.');
        } catch (Throwable $exception) {
            report($exception);

            return $this->failed("Could not sign you in with {$label}. Please try again.");
        }

        if (blank($socialUser->getId())) {
            return $this->failed("{$label} did not return an account id.");
        }

        $idColumn = self::PROVIDERS[$provider];
        $email = $socialUser->getEmail() ? strtolower($socialUser->getEmail()) : null;
        $emailVerified = $email !== null && $this->emailIsVerified($socialUser);

        $user = User::where($idColumn, $socialUser->getId())->first();

        if (! $user && $email && ($existing = User::where('email', $email)->first())) {
            if (! $emailVerified) {
                return $this->failed("An account with {$email} already exists. Log in with your password; {$label} has not verified this email.");
            }
            $user = $existing;
        }

        $user ??= new User([
            'name' => $socialUser->getName() ?: $socialUser->getNickname() ?: 'Player',
            'email' => $email ?: $provider.'-'.$socialUser->getId().'@users.noreply',
        ]);

        $user->forceFill([
            $idColumn => $socialUser->getId(),
            'avatar' => $socialUser->getAvatar() ?: $user->avatar,
            'email_verified_at' => $user->email_verified_at ?? ($emailVerified ? now() : null),
        ])->save();

        Auth::login($user, remember: true);
        $request->session()->regenerate();

        return redirect()->intended(route('home'))->with('status', "Signed in with {$label}.");
    }

    /**
     * Whether the provider vouches for the user's email address.
     */
    private function emailIsVerified(SocialUser $socialUser): bool
    {
        $raw = method_exists($socialUser, 'getRaw') ? $socialUser->getRaw() : [];
        $flag = $raw['email_verified'] ?? $raw['verified_email'] ?? null;

        if ($flag !== null) {
            return filter_var($flag, FILTER_VALIDATE_BOOLEAN);
        }

        return filled($raw['email_verified_at'] ?? null);
    }

    /**
     * Send the user back to the login page with an error.
     */
    private function failed(string $message): RedirectResponse
    {
        return redirect()->route('login')->withErrors(['email' => $message]);
    }
}

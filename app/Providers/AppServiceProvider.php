<?php

namespace App\Providers;

use App\Socialite\NikniqProvider;
use Illuminate\Support\ServiceProvider;
use Laravel\Socialite\Contracts\Factory as SocialiteFactory;
use Laravel\Socialite\SocialiteManager;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->callAfterResolving(SocialiteFactory::class, function (SocialiteManager $socialite): void {
            $socialite->extend('nikniq', function () use ($socialite): NikniqProvider {
                $config = config('services.nikniq');

                $provider = $socialite->buildProvider(NikniqProvider::class, $config)
                    ->scopes(array_filter(explode(' ', (string) $config['scopes'])));

                return $config['pkce'] ? $provider->enablePKCE() : $provider;
            });
        });
    }
}

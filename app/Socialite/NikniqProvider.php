<?php

namespace App\Socialite;

use GuzzleHttp\RequestOptions;
use Illuminate\Support\Arr;
use Laravel\Socialite\Two\AbstractProvider;
use Laravel\Socialite\Two\User;

/**
 * Socialite driver for the NikniQ OAuth 2.0 server (Laravel Passport style endpoints).
 *
 * Endpoints are configurable in config/services.php under "nikniq".
 */
class NikniqProvider extends AbstractProvider
{
    /**
     * The separating character for the requested scopes.
     *
     * @var string
     */
    protected $scopeSeparator = ' ';

    /**
     * Get the authentication URL for the provider.
     *
     * @param  string  $state
     */
    protected function getAuthUrl($state): string
    {
        return $this->buildAuthUrlFromBase($this->endpoint('authorize_path'), $state);
    }

    /**
     * Get the token URL for the provider.
     */
    protected function getTokenUrl(): string
    {
        return $this->endpoint('token_path');
    }

    /**
     * Get the raw user for the given access token.
     *
     * @param  string  $token
     * @return array<string, mixed>
     */
    protected function getUserByToken($token): array
    {
        $response = $this->getHttpClient()->get($this->endpoint('user_path'), [
            RequestOptions::HEADERS => [
                'Accept' => 'application/json',
                'Authorization' => 'Bearer '.$token,
            ],
        ]);

        $payload = json_decode((string) $response->getBody(), true) ?? [];

        return Arr::get($payload, 'data', $payload);
    }

    /**
     * Map the raw user array to a Socialite User instance.
     *
     * @param  array<string, mixed>  $user
     */
    protected function mapUserToObject(array $user): User
    {
        return (new User)->setRaw($user)->map([
            'id' => $user['id'] ?? $user['sub'] ?? null,
            'nickname' => $user['username'] ?? $user['nickname'] ?? null,
            'name' => $user['name'] ?? null,
            'email' => $user['email'] ?? null,
            'avatar' => $user['avatar'] ?? $user['profile_photo_url'] ?? $user['picture'] ?? null,
        ]);
    }

    /**
     * Build an absolute endpoint URL from the configured base URL and path.
     */
    protected function endpoint(string $pathKey): string
    {
        $config = config('services.nikniq');

        return rtrim($config['base_url'], '/').'/'.ltrim($config[$pathKey], '/');
    }
}

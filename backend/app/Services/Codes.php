<?php

namespace App\Services;

use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;

/**
 * Short codes that somebody reads from one screen and types into another. They live in the cache
 * table: they end by themselves, belong in no backup, and losing one costs nothing but a new one.
 */
final class Codes
{
    /** Nothing that looks like something else on a television. */
    private const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

    /** lobby: for members. board: opens without signing in, so it is longer. */
    private const LENGTHS = ['lobby' => 6, 'board' => 8];

    private const HOURS = ['lobby' => 3, 'board' => 24];

    public const RULE = 'required|string|max:32';

    /**
     * Takes the place of an earlier code of this person.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public static function create(string $kind, User $user, array $data): array
    {
        do {
            $code = '';
            for ($i = 0; $i < self::LENGTHS[$kind]; $i++) {
                $code .= self::LETTERS[random_int(0, strlen(self::LETTERS) - 1)];
            }
            $entry = $data + ['code' => $code, 'userId' => $user->id, 'expiresAt' => now()->addHours(self::HOURS[$kind])->toISOString()];
        } while (! Cache::add("$kind:$code", $entry, CarbonImmutable::parse($entry['expiresAt'])));
        self::close($kind, $user);
        Cache::put("$kind-of:$user->id", $code, CarbonImmutable::parse($entry['expiresAt']));

        return $entry;
    }

    /** @return array<string, mixed>|null */
    public static function of(string $kind, User $user): ?array
    {
        $code = Cache::get("$kind-of:$user->id");

        return is_string($code) ? Cache::get("$kind:$code") : null;
    }

    /**
     * Ends with the account of whoever opened it.
     *
     * @return array<string, mixed>|null
     */
    public static function find(string $kind, string $code): ?array
    {
        $entry = Cache::get("$kind:".self::plain($code));

        return $entry !== null && User::where('is_active', true)->whereKey($entry['userId'])->exists() ? $entry : null;
    }

    /**
     * One after the other, so that two people who join at once both get in.
     *
     * @param  \Closure(array<string, mixed>): array<string, mixed>  $change
     * @return array<string, mixed>
     */
    public static function change(string $kind, string $code, \Closure $change): array
    {
        return Cache::lock("$kind-change:".self::plain($code), 10)->block(5, function () use ($kind, $code, $change) {
            $entry = self::find($kind, $code);
            abort_if($entry === null, 404);
            $entry = $change($entry);
            Cache::put("$kind:{$entry['code']}", $entry, CarbonImmutable::parse($entry['expiresAt']));

            return $entry;
        });
    }

    public static function close(string $kind, User $user): void
    {
        $code = Cache::pull("$kind-of:$user->id");
        if (is_string($code)) {
            Cache::forget("$kind:$code");
        }
    }

    /**
     * Who agreed to this match by joining the lobby it was started from.
     *
     * @return list<string>
     */
    public static function joined(User $host, string $match): array
    {
        $lobby = self::of('lobby', $host);

        return $lobby !== null && $lobby['matchId'] === $match ? $lobby['players'] : [];
    }

    private static function plain(string $code): string
    {
        return preg_replace('/[^0-9A-Z]/', '', strtoupper($code)) ?? '';
    }
}

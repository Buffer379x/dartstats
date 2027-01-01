<?php

namespace App\Services;

use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Short codes that somebody reads from one screen and types into another. They live in the cache
 * table: they end by themselves, belong in no backup, and losing one costs nothing but a new one.
 */
final class Codes
{
    public const RULE = 'required|string|max:32';

    /** Nothing that looks like something else on a television. */
    private const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

    /** lobby: for members. board: opens without signing in, so it is longer. */
    private const LENGTHS = ['lobby' => 6, 'board' => 8];

    private const HOURS = ['lobby' => 3, 'board' => 24];

    /**
     * One change after the other for everything that belongs to this person. The lock is a row and
     * not one of the cache, so that it cannot run out halfway. The entries are in the same database:
     * what is saved here happens together with everything else in the transaction, or not at all.
     * Nothing may have been read before, or the entries could be older than the lock.
     *
     * @template T
     *
     * @param  \Closure(): T  $change
     * @return T
     */
    public static function locked(int $user, \Closure $change): mixed
    {
        return DB::transaction(function () use ($user, $change) {
            User::whereKey($user)->lockForUpdate()->value('id');

            return $change();
        }, 3);
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public static function create(string $kind, int $user, array $data): array
    {
        $expires = now()->addHours(self::HOURS[$kind])->toImmutable();
        do {
            $code = '';
            for ($i = 0; $i < self::LENGTHS[$kind]; $i++) {
                $code .= self::LETTERS[random_int(0, strlen(self::LETTERS) - 1)];
            }
            $entry = $data + ['code' => $code, 'userId' => $user, 'expiresAt' => $expires->toISOString()];
        } while (! Cache::add("$kind:$code", $entry, $expires));

        return $entry;
    }

    /**
     * Only within locked(), with an entry that was read there.
     *
     * @param  array<string, mixed>  $entry
     */
    public static function save(string $kind, array $entry): void
    {
        Cache::put("$kind:{$entry['code']}", $entry, CarbonImmutable::parse($entry['expiresAt']));
    }

    /**
     * Ends with the account of whoever opened it.
     *
     * @return array<string, mixed>|null
     */
    public static function find(string $kind, string $code): ?array
    {
        $plain = preg_replace('/[^0-9A-Z]/', '', strtoupper($code)) ?? '';
        $entry = strlen($plain) === self::LENGTHS[$kind] ? Cache::get("$kind:$plain") : null;

        return $entry !== null && User::where('is_active', true)->whereKey($entry['userId'])->exists() ? $entry : null;
    }

    public static function forget(string $kind, string $code): void
    {
        Cache::forget("$kind:$code");
    }
}

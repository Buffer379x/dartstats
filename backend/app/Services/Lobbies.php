<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Where players gather before a match. An entry holds `players` (profile and account of everybody who
 * joined) and `matchId` once the match exists. Joining is the consent to that one match.
 */
final class Lobbies
{
    public const PLAYERS = 32;

    /**
     * The profiles that still belong to the account that joined. Deleted, it leaves a guest behind,
     * whom somebody else may take over.
     *
     * @param  array<string, mixed>  $lobby
     * @return array<string, string> Names by profile, in the order they joined.
     */
    public static function present(array $lobby): array
    {
        $accounts = array_column($lobby['players'], 'userId', 'id');
        $found = DB::table('players')
            ->join('users', 'users.id', 'players.user_id')
            ->where('users.is_active', true)
            ->whereIn('players.id', array_keys($accounts))
            ->get(['players.id', 'players.name', 'players.user_id'])
            ->keyBy('id');
        $names = [];
        foreach ($accounts as $id => $user) {
            if ($found->get($id)?->user_id === $user) {
                $names[$id] = $found[$id]->name;
            }
        }

        return $names;
    }

    /**
     * Creates the match that grew out of a lobby. Whoever is in it has agreed to this one match, not
     * to the next. Afterwards nobody joins any more, and everybody who did learns which match it is.
     *
     * @param  \Closure(array<string, int>): \stdClass  $create  Gets the accounts that have agreed, by profile.
     */
    public static function start(User $host, ?string $code, \Closure $create): \stdClass
    {
        if ($code === null) {
            return $create([]);
        }

        return Codes::locked($host->id, function () use ($host, $code, $create) {
            $lobby = Codes::find('lobby', $code);
            if ($lobby === null || $lobby['userId'] !== $host->id || $lobby['matchId'] !== null) {
                return $create([]);
            }
            $match = $create(array_intersect_key(array_column($lobby['players'], 'userId', 'id'), self::present($lobby)));
            Codes::save('lobby', ['matchId' => $match->id] + $lobby);

            return $match;
        });
    }
}

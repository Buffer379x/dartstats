<?php

namespace App\Services;

use App\Http\Input;
use App\Models\User;
use App\Policies\MatchPolicy;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Tells an open app that something has changed, without saying what. The host has no process that
 * could call a device, so the devices ask, and the answer has to cost next to nothing.
 */
final class Pulse
{
    /**
     * One mark for each part of the app. A mark says nothing but that it differs from the one before.
     *
     * @return array<string, string>
     */
    public static function marks(User $user): array
    {
        $matches = self::state(MatchPolicy::visible($user));

        return array_map(fn ($seen) => substr(hash('sha256', Input::canonical($seen)), 0, 16), [
            'matches' => $matches,
            // Everybody's results, as the rankings show them. They count once a match is over.
            'results' => self::state(DB::table('matches')->where('status', 'finished')),
            'players' => [
                self::rows(DB::table('players')->orderBy('id'), ['id', 'name', 'user_id', 'archived_at', 'merged_into_id']),
                self::rows(DB::table('player_claims')->where('status', 'pending')->orderBy('id'), ['id']),
            ],
            'tournaments' => [
                self::rows(Tournaments::visible($user)->orderBy('id'), ['id', 'data']),
                self::state(DB::table('matches')->whereIn('tournament_id', Tournaments::visible($user)->select('id'))),
            ],
            'account' => [
                $user->me(),
                self::rows(DB::table('equipment')->where('user_id', $user->id)->orderBy('id'), ['id', 'name', 'data']),
            ],
        ]);
    }

    /**
     * Every change of a match raises its revision, every new one has its own beginning.
     *
     * @return array<mixed>
     */
    private static function state(Builder $matches): array
    {
        return (array) $matches->selectRaw('count(*) as n, sum(revision) as r, sum(version) as v, max(started_at) as s, max(finished_at) as f')->first();
    }

    /**
     * @param  list<string>  $columns
     * @return array<mixed>
     */
    private static function rows(Builder $query, array $columns): array
    {
        return $query->get($columns)->map(fn ($row) => array_values((array) $row))->all();
    }
}

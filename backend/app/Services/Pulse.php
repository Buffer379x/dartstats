<?php

namespace App\Services;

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
        $hidden = Rankings::hidden($user);

        return array_map(fn ($seen) => substr(hash('sha256', json_encode($seen, JSON_THROW_ON_ERROR)), 0, 16), [
            'matches' => $matches,
            'results' => [$hidden, self::results($hidden)],
            'players' => [
                self::rows(DB::table('players')->whereNotIn('id', Bots::ids())->orderBy('id'), ['id', 'name', 'user_id', 'archived_at', 'merged_into_id']),
                self::rows(PlayerData::claims($user)->orderBy('c.id'), ['c.id']),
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
     * Every change of a match raises its revision. Together with the ids nothing goes unnoticed, not even
     * a match that takes the place of another one. Sums would be shorter, but not any faster.
     *
     * @return array<string, int>
     */
    private static function state(Builder $matches): array
    {
        return $matches->orderBy('id')->pluck('revision', 'id')->all();
    }

    /**
     * The results this person may see, as in the rankings. They count once a match is over. Two simple
     * questions, put together here: as one they take the database several times as long.
     *
     * @param  list<int>  $hidden
     * @return array<string, int>
     */
    private static function results(array $hidden): array
    {
        $players = DB::table('players')->whereNotIn('id', Bots::ids())->where(fn ($q) => $q->whereNull('user_id')->orWhereNotIn('user_id', $hidden))->pluck('id');
        $played = DB::table('match_participants')->where('consent', 'accepted')->whereIn('player_id', $players)->pluck('match_id', 'match_id')->all();

        return array_intersect_key(self::state(DB::table('matches')->where('status', 'finished')), $played);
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

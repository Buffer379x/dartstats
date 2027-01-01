<?php

namespace App\Policies;

use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class MatchPolicy
{
    public static function visible(User $user): Builder
    {
        $q = DB::table('matches');
        if ($user->role !== 'admin') {
            $q->where(function ($q) use ($user) {
                $q->where('created_by', $user->id)
                    ->orWhereIn('id', DB::table('match_scorekeepers')->select('match_id')->where('user_id', $user->id))
                    ->orWhereIn('id', DB::table('match_participants as p')
                        ->join('players as a', 'a.id', 'p.player_id')
                        ->select('p.match_id')
                        ->where('a.user_id', $user->id));
            });
        }

        return $q;
    }

    /**
     * @return array<mixed>
     */
    public static function permissions(User $u, \stdClass $m): array
    {
        $manage = $u->role === 'admin' || $u->id === $m->created_by;
        $score = self::hosts($u, $m) || ($m->remote && DB::table('match_participants as p')
            ->join('players as a', 'a.id', 'p.player_id')
            ->where('p.match_id', $m->id)
            ->where('a.user_id', $u->id)
            ->exists());

        return compact('manage', 'score');
    }

    /**
     * Ending a match for everybody and showing it to strangers. Where everybody enters their own
     * visits, the players may score without anybody having chosen them for more than that. They are
     * no scorekeepers, so that an older version does not take them for such either.
     */
    public static function hosts(User $u, \stdClass $m): bool
    {
        return $u->role === 'admin' || $u->id === $m->created_by
            || DB::table('match_scorekeepers')->where('match_id', $m->id)->where('user_id', $u->id)->exists();
    }
}

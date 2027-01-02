<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\DB;

/** The key figures of everybody next to each other. Calculated like in PlayerStats, which has all the others. */
final class Rankings
{
    // Raw SQL must not name tables or aliases: both get the table prefix (DB_PREFIX).

    /**
     * The accounts whose figures this person does not get to see.
     *
     * @return list<int>
     */
    public static function hidden(User $u): array
    {
        return User::where('id', '!=', $u->id)->orderBy('id')->get()->filter(fn (User $o) => $o->settings['statsVisibility'] === 'private')->pluck('id')->values()->all();
    }

    /**
     * Whoever keeps their statistics to themselves is missing, except for themselves.
     *
     * @return list<array<string, mixed>>
     */
    public static function get(User $u): array
    {
        $private = self::hidden($u);
        $players = DB::table('players')
            ->whereNull('merged_into_id')
            ->whereNull('archived_at')
            ->whereNotIn('id', Bots::ids())
            ->where(fn ($q) => $q->whereNull('user_id')->orWhereNotIn('user_id', $private))
            ->orderBy('name')
            ->orderBy('id')
            ->pluck('name', 'id');

        $base = DB::table('matches')
            ->join('match_participants as p', 'p.match_id', 'matches.id')
            ->where('p.consent', 'accepted')
            ->where('matches.status', 'finished')
            ->groupBy('p.player_id')
            ->select('p.player_id');
        MatchData::filter($base);
        $visits = $base->clone()->join('match_visits as v', 'v.participant_id', 'p.id');
        $x01 = $visits->clone()->where('matches.mode', 'x01')->selectRaw(
            'sum(score) as points,sum(darts_thrown) as thrown,
             sum(case when round_no<=3 then score end) as early_points,
             sum(case when round_no<=3 then darts_thrown end) as early_darts,
             sum(case when score=180 then 1 else 0 end) as maximums,
             max(checkout) as high_out,
             sum(double_attempts) as attempts,
             count(case when double_attempts is not null then checkout end) as hits,
             sum(relevant) as relevant_count,
             count(case when relevant=1 then double_attempts end) as recorded')->get()->keyBy('player_id');
        $cricket = $visits->where('matches.mode', 'cricket')
            ->selectRaw('sum(marks) as marks,sum(darts_thrown) as thrown')->get()->keyBy('player_id');
        $matches = $base->join('match_results as r', 'r.participant_id', 'p.id')
            ->where('matches.context', 'match')
            ->where('matches.side_count', '>=', 2)
            ->selectRaw('count(*) as played,sum(won) as wins')->get()->keyBy('player_id');

        $list = [];
        foreach ($players as $id => $name) {
            [$s, $c, $m] = [$x01->get($id), $cricket->get($id), $matches->get($id)];
            if (! $s && ! $c && ! $m) {
                continue;
            }
            $list[] = [
                'playerId' => $id,
                'name' => $name,
                'x01' => [
                    'darts' => (int) $s?->thrown,
                    'average' => $s?->thrown ? 3 * $s->points / $s->thrown : null,
                    'first9' => $s?->early_darts ? 3 * $s->early_points / $s->early_darts : null,
                    'first9Darts' => (int) $s?->early_darts,
                    'count180' => (int) $s?->maximums,
                ],
                'checkout' => [
                    'highest' => $s?->high_out,
                    'rate' => $s?->attempts ? $s->hits / $s->attempts : null,
                    'recordedHits' => (int) $s?->hits,
                    'recordedAttempts' => (int) $s?->attempts,
                    'relevantVisits' => (int) $s?->relevant_count,
                    'recordedVisits' => (int) $s?->recorded,
                ],
                'cricket' => [
                    'darts' => (int) $c?->thrown,
                    'marksPerRound' => $c?->thrown ? 3 * $c->marks / $c->thrown : null,
                ],
                'matches' => [
                    'played' => (int) $m?->played,
                    'won' => (int) $m?->wins,
                    'winRate' => $m?->played ? $m->wins / $m->played : null,
                ],
            ];
        }

        return $list;
    }
}

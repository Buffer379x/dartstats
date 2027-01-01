<?php

namespace App\Services;

use App\Http\Input;
use Illuminate\Support\Facades\DB;

/**
 * What somebody has reached, and in which match. Nothing of it is stored: it follows from the matches,
 * so that a correction or a deleted match takes back what rested on it.
 */
final class Achievements
{
    /** In `leg` fewer is better: darts for a leg from 501 or more. */
    public const TIERS = [
        'wins' => [1, 10, 50, 100, 250],
        'streak' => [3, 5, 10, 15, 20],
        'titles' => [1, 3, 5, 10, 20],
        'count180' => [1, 10, 50, 100, 250],
        'checkout' => [40, 80, 100, 130, 170],
        'leg' => [30, 24, 18, 15, 9],
        'average' => [40, 50, 60, 75, 90],
        'nineMarks' => [1, 5, 10, 25, 50],
        'matches' => [10, 50, 100, 250, 500],
        'sessions' => [10, 50, 100, 250, 500],
        'bobs27' => [1, 100, 200, 400, 800],
    ];

    /** A match average over less than three visits is luck. */
    private const DARTS = 9;

    /**
     * @return list<array{kind: string, value: int|float|null, tiers: list<array{goal: int, reached: array{matchId: string|null, date: string}|null}>}>
     */
    public static function get(string $player): array
    {
        $own = fn () => DB::table('matches')
            ->join('match_participants as p', 'p.match_id', 'matches.id')
            ->where('p.player_id', $player)
            ->where('p.consent', 'accepted')
            ->where('matches.status', 'finished');
        // Raw SQL must not name tables or aliases: both get the table prefix.
        $visits = $own()
            ->join('match_visits as v', 'v.participant_id', 'p.id')
            ->whereIn('matches.mode', ['x01', 'cricket'])
            ->groupBy('matches.id')
            ->select('matches.id')
            ->selectRaw('sum(score) as points,sum(darts_thrown) as thrown,sum(case when score=180 then 1 else 0 end) as maximums,
                max(checkout) as high_out,min(won_leg_darts) as leg,sum(case when marks=9 then 1 else 0 end) as nines')
            ->get()
            ->keyBy('id');

        $reached = [];
        $value = array_fill_keys(array_keys(self::TIERS), null);
        $mark = function (string $kind, int|float $now, array $at) use (&$reached, &$value): void {
            $better = fn ($a, $b) => $kind === 'leg' ? $a <= $b : $a >= $b;
            if ($value[$kind] === null || $better($now, $value[$kind])) {
                $value[$kind] = $now;
            }
            foreach (self::TIERS[$kind] as $goal) {
                if ($better($now, $goal)) {
                    $reached[$kind][$goal] ??= $at;
                }
            }
        };
        $sum = ['wins' => 0, 'streak' => 0, 'count180' => 0, 'nineMarks' => 0, 'matches' => 0, 'sessions' => 0];
        // In the order in which they ended, like the winning streak in the statistics.
        foreach ($own()
            ->join('match_results as r', 'r.participant_id', 'p.id')
            ->orderBy('matches.finished_at')
            ->orderBy('matches.id')
            ->select('matches.id', 'matches.started_at', 'matches.context', 'matches.side_count', 'matches.mode', 'matches.config', 'r.won', 'r.result')
            ->lazy(500) as $m) {
            $at = ['matchId' => $m->id, 'date' => Input::iso($m->started_at)];
            if ($m->context === 'training') {
                $mark('sessions', ++$sum['sessions'], $at);
            } elseif ($m->side_count >= 2) {
                $mark('matches', ++$sum['matches'], $at);
                $sum['streak'] = $m->won ? $sum['streak'] + 1 : 0;
                if ($m->won) {
                    $mark('wins', ++$sum['wins'], $at);
                    $mark('streak', $sum['streak'], $at);
                }
            }
            $v = $visits[$m->id] ?? null;
            if ($m->mode === 'x01' && $v) {
                if ($v->maximums > 0) {
                    $mark('count180', $sum['count180'] += $v->maximums, $at);
                }
                if ($v->high_out !== null) {
                    $mark('checkout', (int) $v->high_out, $at);
                }
                if (json_decode($m->config, true)['start'] >= 501) {
                    if ($v->leg !== null) {
                        $mark('leg', (int) $v->leg, $at);
                    }
                    if ($v->thrown >= self::DARTS) {
                        $mark('average', 3 * $v->points / $v->thrown, $at);
                    }
                }
            }
            if ($m->mode === 'cricket' && $v && $v->nines > 0) {
                $mark('nineMarks', $sum['nineMarks'] += $v->nines, $at);
            }
            if ($m->mode === 'bobs27' && $m->result > 0) {
                $mark('bobs27', (int) $m->result, $at);
            }
        }
        foreach (Tournaments::titles($player) as $i => $time) {
            $mark('titles', $i + 1, ['matchId' => null, 'date' => Input::iso($time)]);
        }

        return array_map(fn ($kind, $goals) => [
            'kind' => $kind,
            'value' => $value[$kind],
            'tiers' => array_map(fn ($goal) => ['goal' => $goal, 'reached' => $reached[$kind][$goal] ?? null], $goals),
        ], array_keys(self::TIERS), array_values(self::TIERS));
    }
}

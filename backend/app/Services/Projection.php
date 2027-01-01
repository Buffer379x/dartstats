<?php

namespace App\Services;

use App\Game\Finish;
use App\Game\MatchEngine;
use App\Game\Rounds;
use App\Game\Target;
use App\Game\X01;
use Illuminate\Support\Facades\DB;

final class Projection
{
    public static function rebuild(string $id): void
    {
        DB::transaction(function () use ($id) {
            $m = DB::table('matches')->where('id', $id)->lockForUpdate()->firstOrFail();
            self::replace($m, $m->status === 'finished' ? MatchEngine::replay(json_decode($m->config, true), MatchData::sides($id), MatchData::events($id)) : ['status' => $m->status]);
        });
    }

    /**
     * The figure a mode is compared by from match to match: the best leg, without tie-break rounds.
     * Clock: fewest darts of a leg that was finished, on whichever place. Checkout training: points.
     *
     * @param  array<mixed>  $config
     * @param  array<mixed>  $side
     * @param  array<mixed>  $state
     */
    private static function result(array $config, array $side, array $state, int $index): ?int
    {
        $mode = $config['mode'];
        if (count($side['members']) > 1 || in_array($mode, ['x01', 'cricket', 'killer'], true)) {
            return null;
        }
        if ($mode === 'checkout') {
            return $state['sides'][$index]['points'];
        }
        $points = $darts = [];
        foreach ($state['visits'] as $v) {
            if ($v['side'] !== $index) {
                continue;
            }
            $leg = $v['set'].'/'.$v['leg'];
            $darts[$leg] = ($darts[$leg] ?? 0) + $v['dartsThrown'];
            if ($mode === 'clock' ? $v['finish'] : $v['round'] <= Rounds::regular($config)) {
                $points[$leg] = $mode === 'clock' ? $darts[$leg] : $v['after'];
            }
        }

        return $points ? ($mode === 'clock' ? min($points) : max($points)) : null;
    }

    /**
     * @param  array<mixed>  $state
     */
    public static function replace(\stdClass $m, array $state): void
    {
        foreach (['match_results', 'match_visits'] as $table) {
            DB::table($table)->where('match_id', $m->id)->delete();
        }
        if ($state['status'] !== 'finished') {
            return;
        }
        $config = json_decode($m->config, true);
        $sides = MatchData::sides($m->id);
        $x = $m->mode === 'x01';
        // Elsewhere the rounds are fixed or the darts are the result. In Killer the winner may not even have thrown.
        $perLeg = $x || $m->mode === 'cricket';
        $totals = $legDarts = $visits = $thrown = $last = [];
        $leg = 0;
        foreach ($state['visits'] as $n => $v) {
            $p = $v['participant'];
            $i = $v['side'];
            $totals[$p] ??= ['points' => 0, 'darts' => 0];
            $totals[$p]['points'] += $v['score'];
            $totals[$p]['darts'] += $v['dartsThrown'];
            $legDarts[$i] = ($legDarts[$i] ?? 0) + $v['dartsThrown'];
            // When places are played out, only the first finish decides the leg.
            $winner = $v['finish'] ? ($state['legs'][$leg++]['winner'] ?? null) : null;
            $opened = $x && ($v['before'] !== $config['start'] || $config['in'] === 'straight');
            $visits[$n] = [
                'match_id' => $m->id,
                'participant_id' => $p,
                'event_id' => $v['eventId'],
                'side' => $i,
                'set_no' => $v['set'],
                'leg_no' => $v['leg'],
                'round_no' => $v['round'],
                'kind' => $v['kind'],
                'darts' => $v['darts'] ? json_encode($v['darts']) : null,
                'score' => $v['score'],
                'marks' => $v['marks'],
                'darts_thrown' => $v['dartsThrown'],
                'points_before' => $v['before'],
                'points_after' => $v['after'],
                'bust' => $v['bust'],
                'finish' => $v['finish'],
                'checkout' => $v['checkout'],
                'double_attempts' => $v['doubleAttempts'],
                'relevant' => $x && Finish::attemptsPossible($v['before'], $v['after'], $v['bust'], $config['out'], $opened, $config['in'], $v['dartsThrown']),
                'won_leg_darts' => $perLeg && $winner === $i && count($sides[$i]['members']) === 1 ? $legDarts[$i] : null,
            ];
            $last[$i] = $n;
            if ($v['darts']) {
                $details = $x ? X01::details($v['before'], $opened, $v['darts'], $config) : [];
                foreach ($v['darts'] as $j => $code) {
                    $d = $details[$j] ?? null;
                    $before = $d['before'] ?? null;
                    // Where other fields end the leg as well, nobody knows what a miss was aimed at.
                    $double = ($d['attempt'] ?? false) && $config['out'] === 'double' && Finish::isOneDartFinish($before, 'double');
                    $thrown[$v['eventId']][] = [
                        'code' => $code,
                        'points_before' => $before,
                        'attempt' => $d['attempt'] ?? false,
                        'hit' => $d['hit'] ?? false,
                        'double_segment' => $double ? $before / 2 : null,
                    ];
                }
            }
            if ($winner !== null) {
                // In cut-throat Cricket the winner can be a different side from the thrower.
                if ($perLeg && $winner !== $i && count($sides[$winner]['members']) === 1) {
                    $visits[$last[$winner]]['won_leg_darts'] = $legDarts[$winner];
                }
                $legDarts = [];
            }
        }
        // All at once: a query for each visit takes long where the database is on another machine.
        foreach (array_chunk($visits, 200) as $some) {
            DB::table('match_visits')->insert($some);
        }
        $ids = DB::table('match_visits')->where('match_id', $m->id)->pluck('id', 'event_id');
        $darts = [];
        foreach ($thrown as $event => $rows) {
            foreach ($rows as $row) {
                $darts[] = ['visit_id' => $ids[$event]] + $row;
            }
        }
        foreach (array_chunk($darts, 500) as $some) {
            DB::table('match_darts')->insert($some);
        }
        foreach ($sides as $i => $side) {
            $s = $state['sides'][$i];
            foreach ($side['members'] as $p) {
                $own = array_filter($state['visits'], fn ($v) => $v['participant'] === $p);
                DB::table('match_results')->insert([
                    'match_id' => $m->id,
                    'participant_id' => $p,
                    'result' => self::result($config, $side, $state, $i),
                    'hits' => in_array($m->mode, Target::MODES, true) ? array_sum(array_column($own, 'marks')) : null,
                    'won' => $state['winner'] === $i,
                    'legs_won' => $s['legsTotal'],
                    'legs_lost' => count($state['legs']) - $s['legsTotal'],
                    'sets_won' => $s['setsWon'],
                    'sets_lost' => $state['set'] - $s['setsWon'],
                ] + ($totals[$p] ?? ['points' => 0, 'darts' => 0]));
            }
        }
    }
}

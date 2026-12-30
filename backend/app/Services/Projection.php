<?php

namespace App\Services;

use App\Game\Finish;
use App\Game\MatchEngine;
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
        $totals = $legDarts = [];
        $leg = 0;
        foreach ($state['visits'] as $v) {
            $p = $v['participant'];
            $i = $v['side'];
            $totals[$p] ??= ['points' => 0, 'darts' => 0];
            $totals[$p]['points'] += $v['score'];
            $totals[$p]['darts'] += $v['dartsThrown'];
            $legDarts[$i] = ($legDarts[$i] ?? 0) + $v['dartsThrown'];
            $winner = $v['finish'] ? $state['legs'][$leg++]['winner'] : null;
            $opened = $x && ($v['before'] !== $config['start'] || $config['in'] === 'straight');
            $visit = DB::table('match_visits')->insertGetId([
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
                'won_leg_darts' => $winner === $i && count($sides[$i]['members']) === 1 ? $legDarts[$i] : null,
            ]);
            $lastVisit[$i] = $visit;
            if ($v['darts']) {
                $details = $x ? X01::details($v['before'], $opened, $v['darts'], $config) : [];
                $rows = [];
                foreach ($v['darts'] as $j => $code) {
                    $d = $details[$j] ?? null;
                    $before = $d['before'] ?? null;
                    $double = ($d['attempt'] ?? false) && Finish::isOneDartFinish($before, 'double')
                        && (! $d['hit'] || str_starts_with($code, 'D'));
                    $rows[] = [
                        'visit_id' => $visit,
                        'code' => $code,
                        'points_before' => $before,
                        'attempt' => $d['attempt'] ?? false,
                        'hit' => $d['hit'] ?? false,
                        'double_segment' => $double ? $before / 2 : null,
                    ];
                }
                DB::table('match_darts')->insert($rows);
            }
            if ($winner !== null) {
                // In cut-throat Cricket the winner can be a different side from the thrower.
                if ($winner !== $i && count($sides[$winner]['members']) === 1) {
                    DB::table('match_visits')->where('id', $lastVisit[$winner])->update(['won_leg_darts' => $legDarts[$winner]]);
                }
                $legDarts = [];
            }
        }
        foreach ($sides as $i => $side) {
            $s = $state['sides'][$i];
            foreach ($side['members'] as $p) {
                DB::table('match_results')->insert([
                    'match_id' => $m->id,
                    'participant_id' => $p,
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

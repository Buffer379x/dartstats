<?php

namespace App\Game;

final class Summary
{
    private static function perThree(int $points, int $darts): ?float
    {
        return $darts ? 3 * $points / $darts : null;
    }

    /**
     * @param  array<mixed>  $state
     * @param  list<string>  $participants
     * @return list<array<string,mixed>>
     */
    public static function summarize(array $state, array $participants): array
    {
        $groups = [];
        foreach ($state['visits'] as $v) {
            $groups[$v['participant']][] = $v;
        }
        $result = [];
        foreach ($participants as $participant) {
            $rows = $groups[$participant] ?? [];
            $visits = count($rows);
            $scores = array_column($rows, 'score');
            $darts = array_sum(array_column($rows, 'dartsThrown'));
            $points = array_sum($scores);
            $opening = array_filter($rows, fn ($v) => $v['round'] <= 3);
            $cricket = isset($rows[0]['marks']);
            $marks = $cricket ? array_sum(array_column($rows, 'marks')) : null;
            $attempts = array_column($rows, 'doubleAttempts');
            $known = $visits && ! $cricket && ! in_array(null, $attempts, true);
            $outs = array_filter(array_column($rows, 'checkout'));
            $range = fn (int $low, int $high) => $cricket ? 0 : count(array_filter($scores, fn ($score) => $score >= $low && $score < $high));
            $result[] = compact('participant', 'visits', 'darts', 'points', 'marks') + [
                'average' => $cricket ? null : self::perThree($points, $darts),
                'first9' => $cricket ? null : self::perThree(array_sum(array_column($opening, 'score')), array_sum(array_column($opening, 'dartsThrown'))),
                'highest' => $scores ? max($scores) : null,
                'count60' => $range(60, 100),
                'count100' => $range(100, 140),
                'count140' => $range(140, 180),
                'count180' => $range(180, 181),
                'checkouts' => count($outs),
                'highestCheckout' => $outs ? max($outs) : null,
                'doubleHits' => $known ? count($outs) : null,
                'doubleAttempts' => $known ? array_sum($attempts) : null,
                'marksPerRound' => $cricket ? self::perThree($marks, $darts) : null,
            ];
        }

        return $result;
    }
}

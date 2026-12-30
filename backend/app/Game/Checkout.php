<?php

namespace App\Game;

final class Checkout
{
    private const DEFAULT_DOUBLES = [20, 16, 8, 18, 12, 10, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1, 25];

    private static function setupCost(Darts $d): float
    {
        $n = $d->segment;

        return match (true) {
            $n === 25 => $d->multiplier === 1 ? 9 : 18,
            $d->multiplier === 1 => $n >= 15 ? 1 : 2,
            $d->multiplier === 2 => 20,
            $n === 20 => 6,
            $n === 19 => 7,
            $n >= 17 => 8,
            default => 13 + (17 - $n) / 4
        };
    }

    /** @param list<int> $preferred */
    private static function lastCost(Darts $d, array $preferred): float
    {
        $rank = array_search($d->segment, $preferred, true);

        return match (true) {
            $d->multiplier === 2 && $rank !== false => $rank - 30,
            $d->multiplier === 1 => $d->segment === 25 ? 6 : 0,
            $d->multiplier === 3 => 8 + (20 - $d->segment) / 4,
            default => array_search($d->segment, self::DEFAULT_DOUBLES, true) + ($d->segment === 25 ? 4 : 0)
        };
    }

    /**
     * @param  array{preferredDoubles?:list<int>,limit?:int}  $options
     * @return list<list<string>>
     */
    public static function suggestCheckouts(int $remaining, int $darts, string $out, array $options = []): array
    {
        $best = [];
        $walk = function (int $rest, int $left, array $route, float $cost) use (&$walk, &$best, $out, $options): void {
            if (! Finish::canFinish($rest, $left, $out)) {
                return;
            }
            foreach (Darts::all() as $dart) {
                if (! $dart->value) {
                    continue;
                }
                $after = $rest - $dart->value;
                if (! $after && $dart->satisfies($out)) {
                    $total = $cost + self::lastCost($dart, $options['preferredDoubles'] ?? []) + count($route) * 25;
                    $codes = array_column($route, 'code');
                    $sorted = $codes;
                    sort($sorted);
                    $key = implode(',', $sorted).'>'.$dart->code;
                    $codes[] = $dart->code;
                    if (! isset($best[$key]) || $total < $best[$key][0]) {
                        $best[$key] = [$total, implode(',', $codes), $codes];
                    }
                } elseif ($after > 0 && $left > 1 && ! Finish::isDeadScore($after, $out)) {
                    $order = count($route) === 1 && $route[0]->value < $dart->value ? 1 : 0;
                    $miss = $rest - $dart->segment;
                    $penalty = $dart->multiplier === 3 && (Finish::isDeadScore($miss, $out) || ! Finish::canFinish($miss, $left - 1, $out)) ? 4 : 0;
                    $walk($after, $left - 1, [...$route, $dart], $cost + self::setupCost($dart) + $penalty + $order);
                }
            }
        };
        $walk($remaining, min($darts, 3), [], 0);
        sort($best);

        return array_column(array_slice($best, 0, $options['limit'] ?? 3), 2);
    }
}

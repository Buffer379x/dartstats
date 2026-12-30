<?php

namespace App\Game;

final class Finish
{
    public static function isDeadScore(int $remaining, string $out): bool
    {
        return $remaining < 0 || ($remaining === 1 && $out !== 'straight');
    }

    public static function isOneDartFinish(int $remaining, string $out): bool
    {
        return self::canFinish($remaining, 1, $out);
    }

    public static function canFinish(int $remaining, int $darts, string $out, bool $opened = true, string $inRule = 'straight'): bool
    {
        static $cache = [];
        if ($remaining <= 0 || $darts <= 0 || $remaining > $darts * 60) {
            return false;
        }
        $key = "$remaining-$darts-$out-".($opened ? 'straight' : $inRule);
        if (isset($cache[$key])) {
            return $cache[$key];
        }
        foreach (Darts::all() as $dart) {
            if (! $opened && ! $dart->satisfies($inRule)) {
                continue;
            }
            $rest = $remaining - $dart->value;
            if ($rest === 0 ? $dart->satisfies($out) : (! self::isDeadScore($rest, $out) && self::canFinish($rest, $darts - 1, $out))) {
                return $cache[$key] = true;
            }
        }

        return $cache[$key] = false;
    }

    public static function minDartsToFinish(int $remaining, string $out, bool $opened = true, string $inRule = 'straight'): ?int
    {
        for ($i = 1; $i <= 3; $i++) {
            if (self::canFinish($remaining, $i, $out, $opened, $inRule)) {
                return $i;
            }
        }

        return null;
    }

    /** @return list<int> */
    public static function possibleTotals(bool $opened, string $inRule): array
    {
        static $cache = [];
        $key = $opened ? 'straight' : $inRule;
        if (isset($cache[$key])) {
            return $cache[$key];
        }
        $sums = [0 => true];
        for ($i = 0; $i < 3; $i++) {
            $next = [0 => true];
            foreach ($sums as $sum => $_) {
                foreach (Darts::all() as $dart) {
                    if ($sum || $dart->satisfies($key)) {
                        $next[$sum + $dart->value] = true;
                    }
                }
            }
            $sums = $next;
        }
        ksort($sums);

        return $cache[$key] = array_keys($sums);
    }

    public static function attemptsPossible(int $before, int $after, bool $bust, string $out): bool
    {
        $max = $out === 'double' ? 50 : 60;

        return $before <= $max + 120 && ($bust || $after <= $max);
    }
}

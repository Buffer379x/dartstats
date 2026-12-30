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

    /**
     * Could any dart of a visit have been thrown at a finishing segment? True only if some
     * sequence of $darts darts passes such a position and still gives the reported result.
     */
    public static function attemptsPossible(int $before, int $after, bool $bust, string $out, bool $opened = true, string $inRule = 'straight', int $darts = 3): bool
    {
        if (! $bust && $after === 0) {
            return true;
        }
        for ($thrown = 0; $thrown < $darts; $thrown++) {
            $left = $darts - $thrown;
            foreach (self::openSums($thrown, $opened ? null : $inRule) as $sum => $_) {
                $rest = $before - $sum;
                if (self::isOneDartFinish($rest, $out)
                    && ($bust ? self::canBust($rest, $left, $out) : isset(self::openSums($left, null)[$rest - $after]))) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Scores from which the leg is open after exactly $darts darts, misses included.
     *
     * @param  ?string  $opening  in-rule still to be met, null if the leg is already open
     * @return array<int, true> scores as keys
     */
    private static function openSums(int $darts, ?string $opening): array
    {
        static $cache = [];
        $key = "$darts-$opening";
        if (! isset($cache[$key])) {
            $sums = $opening === null && $darts === 0 ? [0 => true] : [];
            if ($darts > 0) {
                foreach (Darts::all() as $dart) {
                    if ($opening !== null && $dart->satisfies($opening)) {
                        $sums[$dart->value] = true;
                    }
                    foreach (self::openSums($darts - 1, $opening) as $sum => $_) {
                        $sums[$sum + $dart->value] = true;
                    }
                }
            }
            $cache[$key] = $sums;
        }

        return $cache[$key];
    }

    private static function canBust(int $remaining, int $darts, string $out): bool
    {
        if ($darts === 0) {
            return false;
        }
        foreach (Darts::all() as $dart) {
            $rest = $remaining - $dart->value;
            if ($rest === 0 ? ! $dart->satisfies($out) : (self::isDeadScore($rest, $out) || self::canBust($rest, $darts - 1, $out))) {
                return true;
            }
        }

        return false;
    }
}

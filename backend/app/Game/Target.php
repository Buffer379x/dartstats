<?php

namespace App\Game;

/** What a dart is thrown at: S20 any segment of the 20, SB any bull, D20/T20/DB exactly this one, D any double, T any triple. */
final class Target
{
    /** Modes in which a miss only means "not the target". */
    public const MODES = ['shanghai', 'halveit', 'baseball', 'clock', 'killer', 'bobs27', 'jdc', 'targets'];

    public static function number(string $prefix, int $n): string
    {
        return $n <= 20 ? $prefix.$n : ($prefix === 'D' ? 'DB' : 'SB');
    }

    public static function hit(string $target, Darts $dart): bool
    {
        if ($target === 'D' || $target === 'T') {
            return $dart->multiplier === ($target === 'D' ? 2 : 3);
        }
        $aim = Darts::parseDart($target);

        return $dart->multiplier > 0 && $dart->segment === $aim->segment && in_array($aim->multiplier, [1, $dart->multiplier], true);
    }
}

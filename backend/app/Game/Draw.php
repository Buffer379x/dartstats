<?php

namespace App\Game;

/**
 * Who meets whom. A fixture is ['id' => …, 'sides' => [source, source]]. A source is the number of an
 * entrant, or the fixture whose winner or loser comes: ['winnerOf' => id], ['loserOf' => id].
 */
final class Draw
{
    public const THIRD = 'third';

    /**
     * Entrants in the order of their seeds. The first ones get the byes and meet as late as possible.
     *
     * @return list<list<array{id: string, sides: array{mixed, mixed}}>> Rounds, the final last.
     */
    public static function knockout(int $entrants, bool $third): array
    {
        $order = [1];
        while (count($order) < $entrants) {
            $sum = count($order) * 2 + 1;
            $order = array_merge(...array_map(fn ($seed) => [$seed, $sum - $seed], $order));
        }
        $slots = array_map(fn ($seed) => $seed <= $entrants ? $seed - 1 : null, $order);
        $rounds = [];
        for ($round = 1; count($slots) > 1; $round++) {
            $next = $fixtures = [];
            foreach (array_chunk($slots, 2) as $i => [$a, $b]) {
                if ($a === null || $b === null) {
                    $next[] = $a ?? $b;

                    continue;
                }
                $id = "r$round-".($i + 1);
                $fixtures[] = ['id' => $id, 'sides' => [$a, $b]];
                $next[] = ['winnerOf' => $id];
            }
            if ($third && count($slots) === 2 && is_array($slots[0]) && is_array($slots[1])) {
                array_unshift($fixtures, ['id' => self::THIRD, 'sides' => [['loserOf' => $slots[0]['winnerOf']], ['loserOf' => $slots[1]['winnerOf']]]]);
            }
            $rounds[] = $fixtures;
            $slots = $next;
        }

        return $rounds;
    }

    /**
     * Everybody against everybody. Who begins alternates, and is the other one the second time.
     *
     * @return list<list<array{id: string, sides: array{mixed, mixed}}>>
     */
    public static function league(int $entrants, int $times): array
    {
        $circle = range(0, $entrants - 1);
        if ($entrants % 2) {
            $circle[] = null;
        }
        $n = count($circle);
        $pairs = [];
        for ($r = 0; $r < $n - 1; $r++) {
            for ($i = 0; $i < $n / 2; $i++) {
                $pair = [$circle[$i], $circle[$n - 1 - $i]];
                // The first one of the circle never moves, so there the round decides.
                $pairs[$r][] = ($i === 0 ? $r : $i) % 2 ? array_reverse($pair) : $pair;
            }
            $circle = [$circle[0], $circle[$n - 1], ...array_slice($circle, 1, $n - 2)];
        }
        $rounds = [];
        for ($time = 0; $time < $times; $time++) {
            foreach ($pairs as $round) {
                $fixtures = [];
                foreach ($round as [$a, $b]) {
                    if ($a !== null && $b !== null) {
                        $fixtures[] = ['id' => 'r'.(count($rounds) + 1).'-'.(count($fixtures) + 1), 'sides' => $time % 2 ? [$b, $a] : [$a, $b]];
                    }
                }
                $rounds[] = $fixtures;
            }
        }

        return $rounds;
    }
}

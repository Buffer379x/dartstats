<?php

namespace App\Game;

final class Cricket implements GameMode
{
    /**
     * @param  array<mixed>  $config
     */
    public function validate(array $config, int $sides): void
    {
        EngineException::check(count($config) === 3 && in_array($config['variant'] ?? null, ['standard', 'cutthroat', 'noscore'], true), 'invalid_config');
    }

    public function solo(array $config): bool
    {
        return false;
    }

    public function places(): bool
    {
        return false;
    }

    public function out(array $side): bool
    {
        return false;
    }

    /**
     * @param  array<mixed>  $config
     * @return array<mixed>
     */
    public function initial(array $config): array
    {
        return ['points' => 0, 'opened' => true, 'marks' => array_fill_keys([20, 19, 18, 17, 16, 15, 25], 0)];
    }

    /**
     * @param  array<mixed>  $sides
     * @param  array<mixed>  $visit
     * @param  array<mixed>  $config
     * @return array<mixed>
     */
    public function apply(array &$sides, int $index, array $visit, array $config): array
    {
        EngineException::check($visit['kind'] === 'darts');
        $variant = $config['variant'];
        $before = $sides[$index]['points'];
        $marks = $score = 0;
        $winner = null;
        foreach ($visit['darts'] as $code) {
            EngineException::check($winner === null, 'darts_after_end');
            $d = Darts::parseDart($code);
            $n = $d->segment;
            if (! isset($sides[$index]['marks'][$n])) {
                continue;
            }
            $closing = min(3 - $sides[$index]['marks'][$n], $d->multiplier);
            $sides[$index]['marks'][$n] += $closing;
            $marks += $closing;
            $extra = $d->multiplier - $closing;
            $open = array_keys(array_filter($sides, fn ($s) => $s['marks'][$n] < 3));
            if ($extra && $open && $variant !== 'noscore') {
                $marks += $extra;
                foreach ($variant === 'cutthroat' ? $open : [$index] as $i) {
                    $sides[$i]['points'] += $extra * $n;
                    $score += $extra * $n;
                }
            }
            $points = array_column($sides, 'points');
            foreach ([$index, ...array_keys($sides)] as $i) {
                if (min($sides[$i]['marks']) === 3
                    && ($variant === 'noscore' || $sides[$i]['points'] === ($variant === 'cutthroat' ? min($points) : max($points)))) {
                    $winner = $i;
                    break;
                }
            }
        }
        $dartsThrown = count($visit['darts']);
        EngineException::check($winner !== null || $dartsThrown === 3, 'incomplete_visit');

        return compact('score', 'marks', 'dartsThrown', 'before', 'winner') + ['after' => $sides[$index]['points'], 'bust' => false, 'checkout' => null, 'doubleAttempts' => null];
    }
}

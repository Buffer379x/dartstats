<?php

namespace App\Game;

/** One score after the other is finished as in X01, points for each that worked. */
final class CheckoutTraining implements GameMode
{
    public function solo(array $config): bool
    {
        return true;
    }

    public function validate(array $config, int $sides): void
    {
        $between = fn (mixed $v, int $min, int $max) => is_int($v) && $v >= $min && $v <= $max;
        $program = $config['program'] ?? null;
        $targets = $config['targets'] ?? null;
        EngineException::check(count($config) === 7
            && in_array($program, ['catch40', 'ladder', 'fixed', 'random'], true)
            && is_array($targets) && array_is_list($targets)
            && $between(count($targets), 1, $program === 'ladder' ? 1 : 100)
            && $between($config['attempts'] ?? null, 1, 100)
            && $between($config['visits'] ?? null, 1, 10)
            && in_array($config['out'] ?? null, ['straight', 'double', 'master'], true), 'invalid_config');
        foreach ($targets as $target) {
            EngineException::check($between($target, 2, 501), 'invalid_config');
        }
    }

    /**
     * @param  array<mixed>  $config
     * @return array<string,int>
     */
    private static function task(array $config, int $number, int $target): array
    {
        return ['number' => $number, 'target' => $target, 'rest' => $target, 'visits' => $config['visits']];
    }

    public function initial(array $config): array
    {
        return ['points' => 0, 'opened' => true, 'marks' => null, 'task' => self::task($config, 1, $config['targets'][0]), 'darts' => 0];
    }

    public function apply(array &$sides, int $index, array $visit, array $config): array
    {
        $side = &$sides[$index];
        $task = &$side['task'];
        $x01 = [['points' => $task['rest'], 'opened' => true, 'marks' => null]];
        $result = (new X01)->apply($x01, 0, $visit, ['in' => 'straight', 'out' => $config['out']]);
        $side['darts'] += $result['dartsThrown'];
        $task['rest'] = $result['after'];
        $task['visits']--;
        $hit = $result['checkout'] !== null;
        $result['winner'] = null;
        if (! $hit && $task['visits'] > 0) {
            return $result;
        }

        $target = $task['target'];
        if ($config['program'] === 'ladder') {
            $next = $hit ? min(501, $target + 1) : max($config['targets'][0], $target - 1);
            if ($hit) {
                $side['points'] = max($side['points'], $target);
            }
        } else {
            $next = $config['targets'][$task['number'] % count($config['targets'])];
            if ($hit) {
                $side['points'] += $config['program'] === 'catch40' ? max(1, min(3, 5 - $side['darts'])) : 1;
            }
        }
        if ($task['number'] === $config['attempts']) {
            $task['visits'] = 0;
            $result['winner'] = $index;
        } else {
            $task = self::task($config, $task['number'] + 1, $next);
        }
        $side['darts'] = 0;

        return $result;
    }

    public function places(): bool
    {
        return false;
    }

    public function out(array $side): bool
    {
        return false;
    }
}

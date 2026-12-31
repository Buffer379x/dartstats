<?php

namespace App\Game;

/** 1 to 20, then bull. */
final class Clock implements GameMode
{
    private const PREFIX = ['any' => 'S', 'double' => 'D', 'triple' => 'T'];

    private const TARGETS = 21;

    public function solo(array $config): bool
    {
        return false;
    }

    public function validate(array $config, int $sides): void
    {
        $hit = $config['hit'] ?? null;
        EngineException::check(count($config) === 3 && is_string($hit) && isset(self::PREFIX[$hit]), 'invalid_config');
    }

    public function initial(array $config): array
    {
        return ['points' => 0, 'opened' => true, 'marks' => null];
    }

    public function apply(array &$sides, int $index, array $visit, array $config): array
    {
        EngineException::check($visit['kind'] === 'darts');
        $before = $after = $sides[$index]['points'];
        foreach ($visit['darts'] as $code) {
            EngineException::check($after < self::TARGETS, 'darts_after_end');
            if (Target::hit(Target::number(self::PREFIX[$config['hit']], $after + 1), Darts::parseDart($code))) {
                $after++;
            }
        }
        $sides[$index]['points'] = $after;
        $done = $after === self::TARGETS;
        $dartsThrown = count($visit['darts']);
        EngineException::check($done || $dartsThrown === 3, 'incomplete_visit');

        return compact('before', 'after', 'dartsThrown') + [
            'score' => $after - $before,
            'marks' => $after - $before,
            'bust' => false,
            'checkout' => null,
            'doubleAttempts' => null,
            'winner' => $done ? $index : null,
        ];
    }

    public function places(): bool
    {
        return true;
    }

    public function out(array $side): bool
    {
        return false;
    }
}

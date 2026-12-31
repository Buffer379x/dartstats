<?php

namespace App\Game;

/** points = lives, opened = is a killer. */
final class Killer implements GameMode
{
    public function solo(array $config): bool
    {
        return false;
    }

    public function validate(array $config, int $sides): void
    {
        $lives = $config['lives'] ?? null;
        $numbers = $config['numbers'] ?? null;
        EngineException::check(count($config) === 4
            && is_int($lives) && $lives >= 1 && $lives <= 9
            && is_array($numbers) && array_is_list($numbers) && count($numbers) === $sides, 'invalid_config');
        foreach ($numbers as $i => $n) {
            EngineException::check(is_int($n) && $n >= 1 && $n <= 20 && array_search($n, $numbers, true) === $i, 'invalid_config');
        }
        EngineException::check($sides >= 2, 'invalid_sides');
    }

    public function initial(array $config): array
    {
        return ['points' => $config['lives'], 'opened' => false, 'marks' => null];
    }

    public function apply(array &$sides, int $index, array $visit, array $config): array
    {
        EngineException::check($visit['kind'] === 'darts');
        $before = $sides[$index]['points'];
        $marks = $score = 0;
        $winner = null;
        foreach ($visit['darts'] as $code) {
            EngineException::check($winner === null && ! $this->out($sides[$index]), 'darts_after_end');
            $dart = Darts::parseDart($code);
            $hit = $dart->multiplier === 2 ? array_search($dart->segment, $config['numbers'], true) : false;
            if ($hit === false || $this->out($sides[$hit])) {
                continue;
            }
            if ($sides[$index]['opened']) {
                $sides[$hit]['points']--;
                $score += $hit === $index ? 0 : 1;
            } elseif ($hit === $index) {
                $sides[$index]['opened'] = true;
            } else {
                continue;
            }
            $marks++;
            $alive = array_keys(array_filter($sides, fn ($s) => ! $this->out($s)));
            $winner = count($alive) === 1 ? $alive[0] : null;
        }
        $after = $sides[$index]['points'];
        $dartsThrown = count($visit['darts']);
        EngineException::check($winner !== null || $after === 0 || $dartsThrown === 3, 'incomplete_visit');

        return compact('score', 'marks', 'dartsThrown', 'before', 'after', 'winner') + ['bust' => false, 'checkout' => null, 'doubleAttempts' => null];
    }

    public function places(): bool
    {
        return false;
    }

    public function out(array $side): bool
    {
        return $side['points'] === 0;
    }
}

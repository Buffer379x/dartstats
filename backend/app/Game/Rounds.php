<?php

namespace App\Game;

/** Modes in which everybody throws the same number of visits and the points decide. */
final class Rounds implements GameMode
{
    private const HALVE_IT = ['S15', 'S16', 'D', 'S17', 'S18', 'T', 'S19', 'S20', 'SB'];

    public function solo(array $config): bool
    {
        return in_array($config['mode'], ['bobs27', 'jdc', 'targets'], true);
    }

    public function validate(array $config, int $sides): void
    {
        $between = fn (string $key, int $max) => is_int($config[$key] ?? null) && $config[$key] >= 1 && $config[$key] <= $max;
        $targets = $config['targets'] ?? null;
        EngineException::check(match ($config['mode']) {
            'shanghai' => count($config) === 3 && $between('rounds', 20),
            'highscore' => count($config) === 3 && $between('rounds', 50),
            'targets' => count($config) === 4 && $between('visits', 100)
                && is_array($targets) && array_is_list($targets) && $targets && count($targets) <= 21,
            default => count($config) === 2,
        }, 'invalid_config');
        if ($config['mode'] === 'targets') {
            foreach ($targets as $target) {
                EngineException::check(Darts::parseDart($target)->multiplier > 0, 'invalid_config');
            }
        }
    }

    public function initial(array $config): array
    {
        return ['points' => ['halveit' => 40, 'bobs27' => 27][$config['mode']] ?? 0, 'opened' => true, 'marks' => null, 'round' => 0];
    }

    /**
     * Visits without tie-break.
     *
     * @param  array<mixed>  $config
     */
    public static function regular(array $config): int
    {
        return match ($config['mode']) {
            'shanghai', 'highscore' => $config['rounds'],
            'targets' => $config['visits'],
            'bobs27' => 21,
            'jdc' => 19,
            default => 9,
        };
    }

    /**
     * One target for each dart of the visit, null where everything counts.
     *
     * @param  array<mixed>  $config
     * @return list<string>|null
     */
    private static function targets(array $config, int $round): ?array
    {
        $doubles = $config['mode'] === 'jdc' && $round >= 7 && $round <= 13;
        if ($doubles) {
            return array_map(fn ($i) => Target::number('D', 3 * ($round - 7) + $i), [1, 2, 3]);
        }
        $target = match ($config['mode']) {
            'highscore' => null,
            'halveit' => self::HALVE_IT[$round - 1] ?? 'SB',
            'bobs27' => Target::number('D', $round),
            'jdc' => Target::number('S', $round < 7 ? $round + 9 : $round + 1),
            'targets' => $config['targets'][($round - 1) % count($config['targets'])],
            default => Target::number('S', $round),
        };

        return $target === null ? null : [$target, $target, $target];
    }

    public function apply(array &$sides, int $index, array $visit, array $config): array
    {
        $mode = $config['mode'];
        $before = $sides[$index]['points'];
        $round = ++$sides[$index]['round'];
        $targets = self::targets($config, $round);
        $marks = null;
        $shanghai = false;
        if ($visit['kind'] === 'total') {
            EngineException::check($targets === null
                && ! ($visit['bust'] ?? false)
                && $visit['total'] !== null
                && ($visit['dartsUsed'] ?? 3) === 3
                && ($visit['doubleAttempts'] ?? null) === null);
            $score = $visit['total'];
            EngineException::check(in_array($score, Finish::possibleTotals(true, 'straight'), true), 'impossible_total');
        } else {
            EngineException::check(count($visit['darts']) === 3, 'incomplete_visit');
            $hits = [];
            foreach ($visit['darts'] as $i => $code) {
                $dart = Darts::parseDart($code);
                if ($targets === null || Target::hit($targets[$i], $dart)) {
                    $hits[] = $dart;
                }
            }
            $score = array_sum(array_map(fn ($d) => match (true) {
                $mode === 'baseball' => $d->multiplier,
                $mode === 'targets' => 1,
                $mode === 'jdc' && $round >= 7 && $round <= 13 => 50,
                default => $d->value,
            }, $hits));
            $marks = $targets === null ? null : count($hits);
            $shanghai = count(array_unique(array_column($hits, 'multiplier'))) === 3;
            if ($mode === 'jdc' && $shanghai) {
                $score += 100;
            }
        }
        $after = $before + $score;
        $bust = $marks === 0 && in_array($mode, ['halveit', 'bobs27'], true);
        if ($bust) {
            $after = $mode === 'halveit' ? intdiv($before + 1, 2) : max(0, $before - Darts::parseDart($targets[0])->value);
        }
        $sides[$index]['points'] = $after;

        $winner = null;
        if (($mode === 'shanghai' && $shanghai) || ($mode === 'bobs27' && $after === 0)) {
            $winner = $index;
        } elseif ($round >= self::regular($config) && min(array_column($sides, 'round')) === $round) {
            $points = array_column($sides, 'points');
            $leaders = array_keys($points, max($points), true);
            $winner = count($leaders) === 1 ? $leaders[0] : null;
        }

        return compact('score', 'marks', 'before', 'after', 'bust', 'winner') + ['dartsThrown' => 3, 'checkout' => null, 'doubleAttempts' => null];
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

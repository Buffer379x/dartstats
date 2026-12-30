<?php

namespace App\Game;

final class MatchEngine
{
    private static function id(mixed $v): bool
    {
        return is_string($v) && $v !== '';
    }

    private static function countIn(mixed $v, int $min, int $max): bool
    {
        return is_int($v) && $v >= $min && $v <= $max;
    }

    public static function validateSetup(mixed $config, mixed $sides): GameMode
    {
        EngineException::check(is_array($config), 'invalid_config');
        $mode = match ($config['mode'] ?? null) {
            'x01' => new X01,
            'cricket' => new Cricket,
            default => throw new EngineException('invalid_config')
        };
        $mode->validate($config);
        $format = $config['format'] ?? null;
        EngineException::check(is_array($format)
            && count($format) === 3
            && in_array($format['type'] ?? null, ['first_to', 'best_of'], true)
            && self::countIn($format['legs'] ?? null, 1, 99)
            && self::countIn($format['sets'] ?? null, 1, 99), 'invalid_config');
        EngineException::check(is_array($sides) && array_is_list($sides) && self::countIn(count($sides), 1, 16), 'invalid_sides');
        $seen = [];
        foreach ($sides as $s) {
            EngineException::check(is_array($s), 'invalid_sides');
            $m = $s['members'] ?? null;
            EngineException::check(is_array($m) && array_is_list($m) && self::countIn(count($m), 1, 8), 'invalid_sides');
            foreach ($m as $id) {
                EngineException::check(self::id($id) && ! isset($seen[$id]), 'invalid_sides');
                $seen[$id] = true;
            }
        }
        EngineException::check($format['type'] !== 'best_of' || (count($sides) <= 2 && $format['legs'] % 2 && $format['sets'] % 2), 'invalid_config');

        return $mode;
    }

    private static function validateVisit(mixed $v): void
    {
        EngineException::check(is_array($v) && self::id($v['participant'] ?? null));
        if (($v['kind'] ?? null) === 'darts') {
            $d = $v['darts'] ?? null;
            EngineException::check(count($v) === 3 && is_array($d) && array_is_list($d) && self::countIn(count($d), 1, 3));
            foreach ($d as $code) {
                Darts::parseDart($code);
            }

            return;
        }
        EngineException::check(($v['kind'] ?? null) === 'total'
            && array_key_exists('total', $v)
            && ! array_diff(array_keys($v), ['participant', 'kind', 'total', 'bust', 'dartsUsed', 'doubleAttempts']));
        EngineException::check(! array_key_exists('bust', $v) || is_bool($v['bust']));
        EngineException::check(! isset($v['dartsUsed']) || self::countIn($v['dartsUsed'], 1, 3));
        EngineException::check(! isset($v['doubleAttempts']) || self::countIn($v['doubleAttempts'], 0, 3));
        if ($v['total'] === null) {
            EngineException::check($v['bust'] ?? false);
        } else {
            EngineException::check(self::countIn($v['total'], 0, 180), 'impossible_total');
        }
    }

    /**
     * @return array<mixed>
     */
    public static function effectiveVisits(mixed $events): array
    {
        EngineException::check(is_array($events) && array_is_list($events));
        $visits = $seen = [];
        foreach ($events as $event) {
            EngineException::check(is_array($event));
            $id = $event['id'] ?? null;
            $p = $event['payload'] ?? null;
            EngineException::check(self::id($id) && ! isset($seen[$id]) && is_array($p));
            $seen[$id] = true;
            switch ($event['type'] ?? null) {
                case 'visit':
                    self::validateVisit($p);
                    $visits[$id] = ['id' => $id, 'input' => $p];
                    break;
                case 'undo':
                    EngineException::check(! $p);
                    EngineException::check((bool) $visits, 'nothing_to_undo');
                    array_pop($visits);
                    break;
                case 'amend':
                    EngineException::check(count($p) === 2 && self::id($p['target'] ?? null));
                    EngineException::check(isset($visits[$p['target']]), 'unknown_target');
                    self::validateVisit($p['visit'] ?? null);
                    $visits[$p['target']]['input'] = $p['visit'];
                    break;
                default:
                    throw new EngineException('invalid_visit');
            }
        }

        return array_values($visits);
    }

    /**
     * @return array<mixed>
     */
    public static function replay(mixed $config, mixed $sides, mixed $events): array
    {
        $mode = self::validateSetup($config, $sides);
        $count = count($sides);
        $format = $config['format'];
        $target = fn (int $n) => $format['type'] === 'best_of' ? intdiv($n, 2) + 1 : $n;
        $score = array_fill(0, $count, ['setsWon' => 0, 'legsWon' => 0, 'legsTotal' => 0]);
        $legs = $visits = [];
        $set = $leg = 1;
        $starter = $current = 0;
        $winner = null;
        $states = $initial = array_fill(0, $count, $mode->initial($config));
        $rounds = array_fill(0, $count, 0);
        $next = function () use (&$current, &$rounds, &$legs, $sides, $count) {
            $m = $sides[$current]['members'];

            return $m[($rounds[$current] + intdiv(count($legs), $count)) % count($m)];
        };
        foreach (self::effectiveVisits($events) as ['id' => $id,'input' => $input]) {
            EngineException::check($winner === null, 'match_finished');
            EngineException::check($input['participant'] === $next(), 'wrong_thrower');
            $out = $mode->apply($states, $current, $input, $config);
            $legWinner = $out['winner'];
            unset($out['winner']);
            $visits[] = [
                'eventId' => $id,
                'participant' => $input['participant'],
                'side' => $current,
                'set' => $set,
                'leg' => $leg,
                'round' => ++$rounds[$current],
                'kind' => $input['kind'],
                'darts' => $input['darts'] ?? null,
                ...$out,
                'finish' => $legWinner !== null,
            ];
            if ($legWinner === null) {
                $current = ($current + 1) % $count;

                continue;
            }
            $legs[] = compact('set', 'leg', 'starter') + ['winner' => $legWinner];
            $score[$legWinner]['legsTotal']++;
            if (++$score[$legWinner]['legsWon'] >= $target($format['legs'])) {
                if (++$score[$legWinner]['setsWon'] >= $target($format['sets'])) {
                    $winner = $legWinner;

                    continue;
                }
                foreach (array_keys($score) as $i) {
                    $score[$i]['legsWon'] = 0;
                }
                $set++;
                $leg = 1;
            } else {
                $leg++;
            }
            $current = $starter = ($set + $leg - 2) % $count;
            $states = $initial;
            $rounds = array_fill(0, $count, 0);
        }
        foreach ($score as $i => $s) {
            $score[$i] += $states[$i];
        }

        return [
            'status' => $winner === null ? 'live' : 'finished',
            'set' => $set,
            'leg' => $leg,
            'starter' => $starter,
            'throwerSide' => $winner === null ? $current : null,
            'thrower' => $winner === null ? $next() : null,
            'sides' => $score,
            'legs' => $legs,
            'visits' => $visits,
            'winner' => $winner,
        ];
    }
}

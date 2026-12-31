<?php

namespace App\Game;

final class MatchEngine
{
    /** @var array<string, class-string<GameMode>> */
    public const MODES = [
        'x01' => X01::class,
        'cricket' => Cricket::class,
        'shanghai' => Rounds::class,
        'highscore' => Rounds::class,
        'halveit' => Rounds::class,
        'baseball' => Rounds::class,
        'clock' => Clock::class,
        'killer' => Killer::class,
        'bobs27' => Rounds::class,
        'jdc' => Rounds::class,
        'targets' => Rounds::class,
        'checkout' => CheckoutTraining::class,
    ];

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
        $name = $config['mode'] ?? null;
        EngineException::check(is_string($name) && isset(self::MODES[$name]), 'invalid_config');
        $mode = new (self::MODES[$name]);
        $mode->validate($config, is_array($sides) ? count($sides) : 0);
        $format = $config['format'] ?? null;
        EngineException::check(is_array($format)
            && count($format) === (array_key_exists('places', $format) ? 4 : 3)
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
        // With fewer than three sides nobody is left to play against.
        EngineException::check(! array_key_exists('places', $format)
            || ($format['places'] === true && $mode->places() && count($sides) >= 3 && $format['legs'] === 1 && $format['sets'] === 1), 'invalid_config');
        if ($mode->solo($config)) {
            EngineException::check(count($sides) === 1, 'invalid_sides');
            EngineException::check($format['legs'] === 1 && $format['sets'] === 1, 'invalid_config');
        }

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
                case 'stop':
                    EngineException::check(! $p);
                    $visits[$id] = ['id' => $id, 'input' => null];
                    break;
                case 'amend':
                    EngineException::check(count($p) === 2 && self::id($p['target'] ?? null));
                    EngineException::check(isset($visits[$p['target']]['input']), 'unknown_target');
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
        $playPlaces = isset($format['places']);
        $places = array_fill(0, $count, null);
        // Places are played out in one leg, so its winner has won the match.
        $endWithPlaces = function () use (&$places, &$legs, &$score, &$winner, $set, $leg, $starter) {
            $winner = array_search(1, $places, true);
            $legs[] = compact('set', 'leg', 'starter', 'winner');
            $score[$winner] = ['setsWon' => 1, 'legsWon' => 1, 'legsTotal' => 1];
        };
        $next = function () use (&$current, &$rounds, &$legs, $sides, $count) {
            $m = $sides[$current]['members'];

            return $m[($rounds[$current] + intdiv(count($legs), $count)) % count($m)];
        };
        foreach (self::effectiveVisits($events) as ['id' => $id,'input' => $input]) {
            EngineException::check($winner === null, 'match_finished');
            if ($input === null) {
                // The remaining places are not played out.
                EngineException::check(in_array(1, $places, true));
                $endWithPlaces();

                continue;
            }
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
            if ($playPlaces && $legWinner !== null) {
                $places[$legWinner] = count(array_filter($places)) + 1;
                if ($places[$legWinner] === $count - 1) {
                    $places[array_search(null, $places, true)] = $count;
                    $endWithPlaces();

                    continue;
                }
            }
            if ($legWinner === null || $playPlaces) {
                do {
                    $current = ($current + 1) % $count;
                } while ($places[$current] !== null || $mode->out($states[$current]));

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
            $score[$i] += array_intersect_key($states[$i], ['points' => 0, 'opened' => 0, 'marks' => 0, 'task' => 0]) + ($playPlaces ? ['place' => $places[$i]] : []);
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

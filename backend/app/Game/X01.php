<?php

namespace App\Game;

final class X01 implements GameMode
{
    /**
     * @param  array<mixed>  $config
     */
    public function validate(array $config, int $sides): void
    {
        $rules = ['straight', 'double', 'master'];
        $start = $config['start'] ?? null;
        EngineException::check(count($config) === 5
            && is_int($start)
            && $start >= 2
            && $start <= 9999
            && in_array($config['in'] ?? null, $rules, true)
            && in_array($config['out'] ?? null, $rules, true), 'invalid_config');
    }

    public function solo(array $config): bool
    {
        return false;
    }

    public function places(): bool
    {
        return true;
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
        return ['points' => $config['start'], 'opened' => $config['in'] === 'straight', 'marks' => null];
    }

    /**
     * @param  array<mixed>  $sides
     * @param  array<mixed>  $visit
     * @param  array<mixed>  $config
     * @return array<mixed>
     */
    public function apply(array &$sides, int $index, array $visit, array $config): array
    {
        $state = &$sides[$index];
        $before = $state['points'];
        $opened = $state['opened'];
        $out = $config['out'];
        $in = $config['in'];
        if ($visit['kind'] === 'total') {
            $total = $visit['total'];
            $bust = ($visit['bust'] ?? false) || Finish::isDeadScore($before - $total, $out);
            EngineException::check($total === null || in_array($total, Finish::possibleTotals($opened, $in), true), 'impossible_total');
            $after = $bust ? $before : $before - $total;
            $dartsThrown = $visit['dartsUsed'] ?? 3;
            if (! $after) {
                $min = Finish::minDartsToFinish($before, $out, $opened, $in);
                EngineException::check($min !== null && $dartsThrown >= $min, 'impossible_checkout');
                EngineException::check(isset($visit['dartsUsed']) || $min === 3, 'darts_used_required');
            } elseif (! $bust) {
                EngineException::check($dartsThrown === 3, 'incomplete_visit');
            }
            $doubleAttempts = $visit['doubleAttempts'] ?? null;
            if (! Finish::attemptsPossible($before, $after, $bust, $out, $opened, $in, $dartsThrown)) {
                EngineException::check(! $doubleAttempts);
                $doubleAttempts = 0;
            } elseif ($doubleAttempts !== null) {
                EngineException::check($doubleAttempts <= $dartsThrown && ($after || $doubleAttempts > 0));
            }
            $opened = $opened || $total > 0;
        } else {
            $details = self::details($before, $opened, $visit['darts'], $config);
            $dartsThrown = count($details);
            $doubleAttempts = array_sum(array_column($details, 'attempt'));
            $last = $details[$dartsThrown - 1];
            $after = $last['remaining'];
            $bust = $last['bust'];
            $opened = $last['opened'];
            EngineException::check($bust || ! $after || $dartsThrown === 3, 'incomplete_visit');
            if ($bust) {
                $after = $before;
            }
        }
        if (! $bust) {
            $state = ['points' => $after, 'opened' => $opened, 'marks' => null];
        }

        return compact('before', 'after', 'bust', 'dartsThrown', 'doubleAttempts') + [
            'marks' => null,
            'checkout' => $after ? null : $before,
            'score' => $before - $after,
            'winner' => $after ? null : $index,
        ];
    }

    /**
     * @param  array<mixed>  $codes
     * @param  array<mixed>  $config
     * @return array<mixed>
     */
    public static function details(int $points, bool $opened, array $codes, array $config): array
    {
        $out = $config['out'];
        $details = [];
        $bust = false;
        foreach ($codes as $i => $code) {
            EngineException::check(! $bust && $points !== 0, 'darts_after_end');
            $dart = Darts::parseDart($code);
            $before = $points;
            $setup = $points === 50 && $out !== 'straight' && $i < 2 && $dart->segment !== 25;
            $attempt = $opened && ! $setup && Finish::isOneDartFinish($points, $out);
            $opened = $opened || $dart->satisfies($config['in']);
            if ($opened) {
                $points -= $dart->value;
            }
            $bust = Finish::isDeadScore($points, $out) || (! $points && ! $dart->satisfies($out));
            $hit = ! $points && ! $bust;
            $attempt = $attempt || $hit;
            $details[] = compact('code', 'before', 'opened', 'attempt', 'hit', 'bust') + ['remaining' => $points];
        }

        return $details;
    }
}

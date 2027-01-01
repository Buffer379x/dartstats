<?php

namespace App\Services;

use App\Game\Target;
use App\Http\Input;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class PlayerStats
{
    // Raw SQL must not name tables or aliases: both get the table prefix (DB_PREFIX).

    /**
     * @return array<mixed>
     */
    public function get(string $playerId): array
    {
        $base = DB::table('matches')
            ->join('match_participants as p', 'p.match_id', 'matches.id')
            ->where('p.player_id', $playerId)
            ->where('p.consent', 'accepted')
            ->where('matches.status', 'finished');
        MatchData::filter($base, $playerId);
        $results = $base->clone()->join('match_results as r', 'r.participant_id', 'p.id');
        $visits = $base->clone()->join('match_visits as v', 'v.participant_id', 'p.id');
        $competitive = $results->clone()->where('matches.context', 'match')->where('matches.side_count', '>=', 2);
        $played = $won = $currentStreak = $bestStreak = $legsWon = $legsLost = $setsWon = $setsLost = 0;
        $modes = [];
        foreach ($competitive->clone()
            ->orderBy('matches.finished_at')
            ->orderBy('matches.id')
            ->select('r.won', 'r.legs_won', 'r.legs_lost', 'r.sets_won', 'r.sets_lost', 'matches.mode')
            ->lazy(500) as $r) {
            $played++;
            $won += $r->won;
            $legsWon += $r->legs_won;
            $legsLost += $r->legs_lost;
            $setsWon += $r->sets_won;
            $setsLost += $r->sets_lost;
            $currentStreak = $r->won ? $currentStreak + 1 : 0;
            $bestStreak = max($currentStreak, $bestStreak);
            $modes[$r->mode] ??= ['mode' => $r->mode, 'played' => 0, 'won' => 0];
            $modes[$r->mode]['played']++;
            $modes[$r->mode]['won'] += $r->won;
        }
        $matches = compact('played', 'won', 'currentStreak', 'bestStreak', 'legsWon', 'legsLost', 'setsWon', 'setsLost') + ['lost' => $played - $won, 'winRate' => $played ? $won / $played : null];
        // Names of their own, so that raw SQL can tell them from the columns of the player.
        $rivals = DB::table('match_participants as o')
            ->join('players as a', 'a.id', 'o.player_id')
            ->join('match_results as s', 's.participant_id', 'o.id')
            ->where('o.consent', 'accepted')
            ->select('o.match_id as rival_match', 'o.side as rival_side', 'a.id as rival_id', 'a.name as rival_name', 's.won as rival_won', 's.legs_won as rival_legs');
        $opponents = $competitive->joinSub($rivals, 'rivals', 'rival_match', 'matches.id')
            ->whereColumn('rival_side', '!=', 'p.side')
            ->groupBy('rival_id', 'rival_name')
            ->select('rival_id', 'rival_name')
            ->selectRaw('count(*) as played,sum(won) as wins,sum(rival_won) as losses,sum(legs_won) as own_legs,sum(rival_legs) as other_legs')
            ->orderByDesc('played')
            ->orderBy('rival_id')
            ->get()
            ->map(fn ($r) => [
                'playerId' => $r->rival_id,
                'name' => $r->rival_name,
                'played' => (int) $r->played,
                'won' => (int) $r->wins,
                'lost' => (int) $r->losses,
                'legsWon' => (int) $r->own_legs,
                'legsLost' => (int) $r->other_legs,
            ])
            ->all();
        $modes = array_values($modes);
        $r = $results->clone()
            ->selectRaw('sum(legs_won) as lw,sum(legs_lost) as ll,sum(sets_won) as sw,sum(sets_lost) as sl')
            ->firstOrFail();
        $l = $visits->clone()
            ->selectRaw('min(won_leg_darts) as best,max(won_leg_darts) as worst,sum(won_leg_darts) as total,count(won_leg_darts) as n')
            ->firstOrFail();
        $legs = [
            'won' => (int) $r->lw,
            'lost' => (int) $r->ll,
            'bestDarts' => $l->best,
            'worstDarts' => $l->worst,
            'averageDarts' => $l->n ? $l->total / $l->n : null,
        ];
        $sets = ['won' => (int) $r->sw, 'lost' => (int) $r->sl];
        $c = $visits->clone()
            ->where('matches.mode', 'cricket')
            ->selectRaw('count(*) as n,sum(marks) as marks,sum(darts_thrown) as thrown')
            ->firstOrFail();
        $cricket = [
            'visits' => (int) $c->n,
            'darts' => (int) $c->thrown,
            'marksPerRound' => $c->thrown ? 3 * $c->marks / $c->thrown : null,
        ];
        $details = $visits->clone()->join('match_darts as d', 'd.visit_id', 'v.id');
        $darts = (object) $details->clone()
            // "Not the target" says nothing about where the dart went.
            ->where(fn ($q) => $q->where('d.code', '!=', 'M')->orWhereNotIn('matches.mode', Target::MODES))
            ->selectRaw('code,count(*) as n')
            ->groupBy('d.code')
            ->pluck('n', 'code')
            ->map(fn ($n) => (int) $n)
            ->all();
        $offTarget = $details->clone()->where('d.code', 'M')->whereIn('matches.mode', Target::MODES)->count();
        $doubles = [];
        foreach ($details->whereNotNull('d.double_segment')
            ->groupBy('d.double_segment', 'd.code')
            ->orderBy('d.double_segment')
            ->orderBy('d.code')
            ->selectRaw('double_segment,code,count(*) as n,sum(hit) as hits')
            ->get() as $d) {
            $doubles[$d->double_segment] ??= ['segment' => $d->double_segment, 'hits' => 0, 'attempts' => 0, 'darts' => []];
            $doubles[$d->double_segment]['hits'] += (int) $d->hits;
            $doubles[$d->double_segment]['attempts'] += (int) $d->n;
            $doubles[$d->double_segment]['darts'][$d->code] = (int) $d->n;
        }
        $doubles = array_values($doubles);
        // The day a match was started on, like in the filters: an evening does not end at midnight.
        $zone = $this->timezone();
        $dayOf = fn (string $time) => CarbonImmutable::parse($time, 'UTC')->setTimezone($zone)->format('Y-m-d');
        $sessions = $seconds = 0;
        $days = [];
        foreach ($results->clone()
            ->where('context', 'training')
            ->orderBy('matches.id')
            ->select('started_at', 'finished_at')
            ->lazy(500) as $s) {
            $day = $dayOf($s->started_at);
            $duration = max(0, strtotime($s->finished_at) - strtotime($s->started_at));
            $days[$day] ??= ['date' => $day, 'sessions' => 0, 'minutes' => 0];
            $sessions++;
            $seconds += $duration;
            $days[$day]['sessions']++;
            $days[$day]['minutes'] += $duration / 60;
        }
        ksort($days);
        $training = ['sessions' => $sessions, 'minutes' => (int) round($seconds / 60), 'days' => array_values($days)];
        $trend = $this->trend($results->clone()->where('mode', 'x01')->leftJoin('match_visits as v', 'v.participant_id', 'p.id'), $dayOf);

        $programs = $this->programs($results->clone());

        $scoring = $this->scoring($visits->clone()->where('mode', 'x01'), $results->where('mode', 'x01'), $doubles);
        $scoring['records']['leg'] = $this->firstTime($visits, 'won_leg_darts', $legs['bestDarts']);

        return compact('playerId', 'matches', 'opponents', 'modes', 'legs', 'sets', 'cricket', 'programs', 'darts', 'offTarget', 'training', 'trend') + $scoring;
    }

    /** Of the device that asks. What this server does not know is no reason to show nothing. */
    private function timezone(): \DateTimeZone
    {
        try {
            return new \DateTimeZone(request()->query('tz') ?? 'UTC');
        } catch (\Throwable) {
            return new \DateTimeZone('UTC');
        }
    }

    /**
     * X01 by day, also of somebody who never got to throw. Added up here, because every database has its own way to deal with time zones.
     *
     * @param  \Closure(string): string  $dayOf
     * @return list<array<string, mixed>>
     */
    private function trend(Builder $visits, \Closure $dayOf): array
    {
        $days = [];
        foreach ($visits
            ->groupBy('matches.id', 'matches.started_at')
            ->select('matches.started_at')
            ->selectRaw(
                'sum(score) as points,sum(darts_thrown) as thrown,
                 sum(case when round_no<=3 then score end) as early_points,
                 sum(case when round_no<=3 then darts_thrown end) as early_darts,
                 sum(double_attempts) as attempts,
                 count(case when double_attempts is not null then checkout end) as hits')
            ->get() as $m) {
            $day = $dayOf($m->started_at);
            $days[$day] ??= ['points' => 0, 'thrown' => 0, 'early_points' => 0, 'early_darts' => 0, 'attempts' => null, 'hits' => null, 'matches' => 0];
            $days[$day]['matches']++;
            foreach (['points', 'thrown', 'early_points', 'early_darts'] as $sum) {
                $days[$day][$sum] += $m->$sum;
            }
            if ($m->attempts !== null) {
                $days[$day]['attempts'] += $m->attempts;
                $days[$day]['hits'] += $m->hits;
            }
        }
        ksort($days);

        return array_map(fn ($date, $d) => [
            'date' => $date,
            'average' => $d['thrown'] ? 3 * $d['points'] / $d['thrown'] : null,
            'darts' => (int) $d['thrown'],
            'matches' => $d['matches'],
            'first9' => $d['early_darts'] ? 3 * $d['early_points'] / $d['early_darts'] : null,
            'first9Darts' => (int) $d['early_darts'],
            'checkoutHits' => $d['hits'],
            'checkoutAttempts' => $d['attempts'],
        ], array_keys($days), $days);
    }

    /**
     * The match in which a best value was reached first.
     *
     * @return array{matchId: string, date: string}|null
     */
    private function firstTime(Builder $visits, string $column, ?int $value): ?array
    {
        return $value === null ? null : $this->moment($visits->clone()
            ->where('v.'.$column, $value)
            ->orderBy('matches.started_at')
            ->orderBy('matches.id')
            ->first(['matches.id', 'matches.started_at']));
    }

    /**
     * @return array{matchId: string, date: string}|null
     */
    private function moment(?\stdClass $match): ?array
    {
        return $match ? ['matchId' => $match->id, 'date' => Input::iso($match->started_at)] : null;
    }

    /**
     * Results of every mode except X01 and Cricket, one entry per mode and settings.
     *
     * @return list<array<string, mixed>>
     */
    private function programs(Builder $query): array
    {
        $programs = $results = [];
        foreach ($query->whereNotIn('matches.mode', ['x01', 'cricket'])
            ->orderBy('matches.started_at')
            ->orderBy('matches.id')
            ->select('config', 'started_at', 'finished_at', 'result', 'hits', 'darts')
            ->lazy(500) as $r) {
            $config = json_decode($r->config, true);
            // What was drawn or only says how long it takes does not make it another program.
            unset($config['format'], $config['numbers']);
            if (($config['program'] ?? null) === 'random') {
                unset($config['targets']);
            }
            $key = Input::canonical($config);
            $programs[$key] ??= ['config' => $config, 'sessions' => 0, 'best' => null, 'bestAt' => null, 'average' => null, 'hits' => null, 'darts' => 0, 'minutes' => 0, 'history' => []];
            $results[$key] ??= ['sum' => 0, 'count' => 0];
            $programs[$key]['sessions']++;
            $programs[$key]['darts'] += $r->darts;
            $programs[$key]['minutes'] += max(0, strtotime($r->finished_at) - strtotime($r->started_at)) / 60;
            if ($r->hits !== null) {
                $programs[$key]['hits'] += $r->hits;
            }
            if ($r->result === null) {
                continue;
            }
            $best = $programs[$key]['best'];
            if ($best === null || ($config['mode'] === 'clock' ? $r->result < $best : $r->result > $best)) {
                $programs[$key]['best'] = $r->result;
                $programs[$key]['bestAt'] = Input::iso($r->started_at);
            }
            $results[$key]['sum'] += $r->result;
            $results[$key]['count']++;
            $programs[$key]['history'][] = ['date' => Input::iso($r->started_at), 'result' => $r->result];
            if (count($programs[$key]['history']) > 30) {
                array_shift($programs[$key]['history']);
            }
        }
        foreach ($programs as $key => $p) {
            $programs[$key]['minutes'] = (int) round($p['minutes']);
            $programs[$key]['average'] = $results[$key]['count'] ? $results[$key]['sum'] / $results[$key]['count'] : null;
        }

        return array_values($programs);
    }

    /**
     * @param  array<mixed>  $doubles
     * @return array<mixed>
     */
    private function scoring(Builder $q, Builder $results, array $doubles): array
    {
        $s = $q->clone()->selectRaw(
            'count(*) as n,sum(score) as points,sum(score*score) as squares,sum(darts_thrown) as thrown,max(score) as highest,
             max(case when round_no=1 then score end) as opening,
             sum(case when round_no<=3 then score end) as early_points,
             sum(case when round_no<=3 then darts_thrown end) as early_darts,
             count(checkout) as finishes,max(checkout) as high_out,sum(checkout) as out_points,
             sum(case when checkout>100 then 1 else 0 end) as high_count,
             sum(double_attempts) as attempts,
             count(case when double_attempts is not null then checkout end) as hits,
             sum(relevant) as relevant_count,
             count(case when relevant=1 then double_attempts end) as recorded')->firstOrFail();
        $best = $results->where('r.darts', '>', 0)
            ->orderByRaw('3.0*points/darts desc')
            ->orderBy('matches.started_at')
            ->orderBy('matches.id')
            ->first(['r.points', 'r.darts', 'matches.id', 'matches.started_at']);
        $counts = $q->clone()->selectRaw('score,count(*) as n')->groupBy('score')->pluck('n', 'score');
        $ranges = [];
        foreach ([[0, 39], [40, 59], [60, 99], [100, 139], [140, 179], [180, 180]] as [$from,$to]) {
            $count = 0;
            for ($i = $from; $i <= $to; $i++) {
                $count += $counts[$i] ?? 0;
            }
            $ranges[] = compact('from', 'to', 'count');
        }
        $x01 = [
            'visits' => (int) $s->n,
            'darts' => (int) $s->thrown,
            'average' => $s->thrown ? 3 * $s->points / $s->thrown : null,
            'first9' => $s->early_darts ? 3 * $s->early_points / $s->early_darts : null,
            'bestMatchAverage' => $best ? 3 * $best->points / $best->darts : null,
            'highestVisit' => $s->highest,
            'highestOpening' => $s->opening,
            'deviation' => $s->n ? sqrt(max(0, $s->squares / $s->n - ($s->points / $s->n) ** 2)) : null,
            'ranges' => $ranges,
            'count180' => (int) ($counts[180] ?? 0),
        ];
        $checkout = [
            'count' => (int) $s->finishes,
            'highest' => $s->high_out,
            'average' => $s->finishes ? $s->out_points / $s->finishes : null,
            'over100' => (int) $s->high_count,
            'rate' => $s->attempts ? $s->hits / $s->attempts : null,
            'recordedHits' => (int) $s->hits,
            'recordedAttempts' => (int) $s->attempts,
            'relevantVisits' => (int) $s->relevant_count,
            'recordedVisits' => (int) $s->recorded,
            'doubles' => $doubles,
        ];

        $records = [
            'average' => $this->moment($best),
            'visit' => $this->firstTime($q, 'score', $s->highest),
            'checkout' => $this->firstTime($q, 'checkout', $s->high_out),
        ];

        return compact('x01', 'checkout', 'records');
    }
}

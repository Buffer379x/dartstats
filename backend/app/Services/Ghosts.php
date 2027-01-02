<?php

namespace App\Services;

use App\Game\MatchEngine;
use App\Game\Rounds;
use App\Http\ApiError;
use App\Http\Input;
use Illuminate\Support\Facades\DB;

/**
 * The ghost of a player throws legs they have really played, visit by visit. Only where a side plays
 * for itself: in Cricket and Killer a visit means something else as soon as the others throw differently.
 * Only legs the player has played to the end, since nobody knows how the others would have gone on.
 */
final class Ghosts
{
    const MODES = ['x01', 'shanghai', 'highscore', 'halveit', 'baseball', 'clock'];

    /** 'chosen' is never offered: the player has picked those legs, see pick(). */
    const KINDS = ['random', 'best', 'recent', 'months1', 'months3', 'months6', 'months12', 'chosen'];

    /** More legs than that start over. */
    const LEGS = 10;

    /** So long that nobody gets there, only as a limit for what is sent. */
    const VISITS = 500;

    private const RULES = 40;

    /** So many legs to choose from at a time. */
    private const PAGE = 30;

    /**
     * Every set of rules the player has played lately, with the legs of each ghost.
     *
     * @return list<array<string, mixed>>
     */
    public static function of(string $player): array
    {
        // One view of the data: a match may be reopened in the meantime, and its visits are gone then.
        return DB::transaction(fn () => self::find($player));
    }

    /**
     * Every leg played to the end under these rules, to choose from, a page at a time.
     *
     * @param  array<mixed>  $rules
     * @return array{legs: list<array<string, mixed>>, total: int}
     */
    public static function pick(string $player, array $rules, bool $best, int $offset): array
    {
        return DB::transaction(function () use ($player, $rules, $best, $offset) {
            $ended = self::played($player)[Input::canonical($rules)]['ended'] ?? [];
            $legs = $ended ? self::legs($rules, $ended) : [];
            $page = array_slice($best ? self::sorted($rules, $legs) : $legs, $offset, self::PAGE);
            if (! $page) {
                return ['legs' => [], 'total' => count($legs)];
            }
            // Whom it was played against says more than the date.
            $others = DB::table('match_participants as p')
                ->join('match_participants as o', fn ($j) => $j->on('o.match_id', 'p.match_id')->on('o.id', '!=', 'p.id'))
                ->join('players as n', 'n.id', 'o.player_id')
                ->whereIn('p.id', array_unique(array_column($page, 'participant')))
                ->orderBy('o.side')->orderBy('o.position')
                ->get(['p.id', 'n.name'])
                ->groupBy('id');
            $used = [];
            foreach ($page as $leg) {
                $used[self::key($leg)] = $leg;
            }

            return [
                'legs' => array_map(
                    fn ($leg, $of) => $leg + ['against' => $others->get($of['participant'], collect())->pluck('name')->all()],
                    self::withVisits($rules, $used),
                    $page,
                ),
                'total' => count($legs),
            ];
        });
    }

    /**
     * The matches of a player by their rules, the latest first.
     *
     * @return array<string, array{config: array<mixed>, ended: array<string, string>}>
     */
    private static function played(string $player): array
    {
        $matches = DB::table('matches')
            ->join('match_participants as p', 'p.match_id', 'matches.id')
            ->where('p.player_id', $player)
            ->where('p.consent', 'accepted')
            ->where('matches.status', 'finished')
            // A real match keeps what its ghost throws, and nobody has thrown that.
            ->where('matches.demo', false)
            ->whereIn('matches.mode', self::MODES)
            // In a team the others have thrown a part of the leg.
            ->whereNotExists(fn ($q) => $q->from('match_participants as mate')
                ->whereColumn('mate.match_id', 'p.match_id')
                ->whereColumn('mate.side', 'p.side')
                ->whereColumn('mate.id', '!=', 'p.id'))
            ->orderByDesc('matches.finished_at')
            ->orderByDesc('matches.id')
            ->get(['p.id', 'matches.config', 'matches.finished_at']);
        $played = [];
        foreach ($matches as $m) {
            $rules = json_decode($m->config, true);
            unset($rules['format']);
            $key = Input::canonical($rules);
            $played[$key] ??= ['config' => $rules, 'ended' => []];
            $played[$key]['ended'][$m->id] = $m->finished_at;
        }

        return $played;
    }

    /** @return list<array<string, mixed>> */
    private static function find(string $player): array
    {
        $ghosts = [];
        foreach (self::played($player) as ['config' => $rules, 'ended' => $ended]) {
            $legs = self::legs($rules, $ended);
            if ($legs) {
                $ghosts[] = ['config' => $rules] + self::choose($rules, $legs);
            }
            if (count($ghosts) === self::RULES) {
                break;
            }
        }

        return $ghosts;
    }

    /**
     * The legs played to the end, the latest first.
     *
     * @param  array<mixed>  $rules
     * @param  array<string, string>  $ended  end of the match by participant
     * @return list<array{participant: string, set: int, leg: int, date: string, result: int, darts: int}>
     */
    private static function legs(array $rules, array $ended): array
    {
        $regular = self::regular($rules);
        $order = array_flip(array_keys($ended));
        // A database takes only so many values at once.
        $rows = collect(array_keys($ended))->chunk(1000)->flatMap(fn ($some) => DB::table('match_visits')
            ->whereIn('participant_id', $some)
            ->groupBy('participant_id', 'set_no', 'leg_no')
            ->select('participant_id', 'set_no', 'leg_no')
            // What was thrown in a tie-break is left out. Shanghai may end a leg before all rounds are played.
            ->selectRaw('max(round_no) as visits,sum(finish) as finishes,
                sum(case when round_no<=? then darts_thrown else 0 end) as thrown,
                sum(case when round_no=? or (round_no<? and finish=1) then points_after else 0 end) as points', [$regular, $regular, $regular])
            ->get());
        $byRounds = self::byRounds($rules);

        return $rows
            ->filter(fn ($r) => $byRounds ? $r->finishes > 0 || $r->visits >= $regular : $r->finishes > 0 && $r->visits <= self::VISITS)
            ->sort(fn ($a, $b) => [$order[$a->participant_id], $b->set_no, $b->leg_no] <=> [$order[$b->participant_id], $a->set_no, $a->leg_no])
            ->map(fn ($r) => [
                'participant' => $r->participant_id,
                'set' => $r->set_no,
                'leg' => $r->leg_no,
                'date' => $ended[$r->participant_id],
                'result' => (int) ($byRounds ? $r->points : $r->thrown),
                'darts' => (int) $r->thrown,
            ])
            ->values()
            ->all();
    }

    /** @param array<mixed> $rules */
    private static function byRounds(array $rules): bool
    {
        return ! in_array($rules['mode'], ['x01', 'clock'], true);
    }

    /** @param array<mixed> $rules */
    private static function regular(array $rules): int
    {
        return self::byRounds($rules) ? Rounds::regular($rules) : self::VISITS;
    }

    /**
     * @param  array<mixed>  $rules
     * @param  list<array{participant: string, set: int, leg: int, date: string, result: int, darts: int}>  $legs
     * @return array<string, mixed>
     */
    private static function choose(array $rules, array $legs): array
    {
        $random = $legs;
        shuffle($random);
        $chosen = ['random' => $random, 'best' => self::sorted($rules, $legs), 'recent' => $legs];
        foreach ([1, 3, 6, 12] as $months) {
            $until = now()->subMonthsNoOverflow($months)->format('Y-m-d H:i:s.u');
            $chosen["months$months"] = array_values(array_filter($legs, fn ($leg) => $leg['date'] <= $until));
        }
        $used = $kinds = [];
        $previous = null;
        foreach ($chosen as $kind => $list) {
            $list = array_slice($list, 0, self::LEGS);
            // Who has not played since then is no other ghost.
            if (! $list || $list === $previous) {
                continue;
            }
            $previous = $kind === 'random' ? null : $list;
            $indexes = [];
            foreach ($list as $leg) {
                $key = self::key($leg);
                $used[$key] ??= ['index' => count($used)] + $leg;
                $indexes[] = $used[$key]['index'];
            }
            $kinds[] = ['kind' => $kind, 'legs' => $indexes];
        }

        return ['kinds' => $kinds, 'legs' => self::withVisits($rules, $used), 'total' => count($legs)];
    }

    /** @param array{participant: string, set: int, leg: int} $leg */
    private static function key(array $leg): string
    {
        return "{$leg['participant']}/{$leg['set']}/{$leg['leg']}";
    }

    /**
     * The best first. Sorting is stable, so of equal legs the latest comes first.
     *
     * @param  array<mixed>  $rules
     * @param  list<array{participant: string, set: int, leg: int, date: string, result: int, darts: int}>  $legs
     * @return list<array{participant: string, set: int, leg: int, date: string, result: int, darts: int}>
     */
    private static function sorted(array $rules, array $legs): array
    {
        $sign = self::byRounds($rules) ? -1 : 1;
        usort($legs, fn ($a, $b) => $sign * ($a['result'] <=> $b['result']));

        return $legs;
    }

    /**
     * @param  array<mixed>  $rules
     * @param  array<string, array<string, mixed>>  $legs
     * @return list<array<string, mixed>>
     */
    private static function withVisits(array $rules, array $legs): array
    {
        $visits = [];
        $rows = DB::table('match_visits')
            ->whereIn('participant_id', array_unique(array_column($legs, 'participant')))
            ->whereIn('set_no', array_unique(array_column($legs, 'set')))
            ->whereIn('leg_no', array_unique(array_column($legs, 'leg')))
            ->where('round_no', '<=', self::regular($rules))
            ->orderBy('id')
            ->get();
        foreach ($rows as $v) {
            $visits["{$v->participant_id}/{$v->set_no}/{$v->leg_no}"][] = self::visit($v);
        }

        return array_map(fn ($leg, $key) => [
            'date' => Input::iso($leg['date']),
            'result' => $leg['result'],
            'darts' => $leg['darts'],
            'visits' => $visits[$key],
        ], $legs, array_keys($legs));
    }

    /**
     * As it was entered: single darts only where they are known.
     *
     * @return array<string, mixed>
     */
    private static function visit(\stdClass $v): array
    {
        if ($v->kind === 'darts') {
            return ['kind' => 'darts', 'darts' => json_decode($v->darts, true)];
        }

        return ['kind' => 'total', 'total' => $v->bust ? null : $v->score]
            + ($v->bust ? ['bust' => true] : [])
            + ($v->bust || $v->checkout !== null ? ['dartsUsed' => $v->darts_thrown] : [])
            + ($v->double_attempts === null ? [] : ['doubleAttempts' => $v->double_attempts]);
    }

    /**
     * A ghost needs legs that can be thrown under the rules of the match, each of them to its end.
     * Whether they are the ones the player has thrown is not checked: the device enters the visits
     * of everybody, so it could enter others anyway.
     *
     * @param  array<mixed>  $d  the match to create
     */
    public static function check(array $d): void
    {
        $sides = array_filter($d['sides'], fn ($side) => in_array(Bots::GHOST, array_column($side['members'], 'playerId'), true));
        $ghost = $d['ghost'] ?? null;
        ApiError::ensure(($ghost !== null) === (bool) $sides);
        if ($ghost === null) {
            return;
        }
        ApiError::ensure(count(reset($sides)['members']) === 1 && in_array($d['config']['mode'] ?? null, self::MODES, true));
        $config = ['format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]] + $d['config'];
        foreach ($ghost['legs'] as $leg) {
            Input::date($leg['date']);
            $events = [];
            foreach ($leg['visits'] as $i => $visit) {
                ApiError::ensure(is_array($visit));
                $events[] = ['id' => "v$i", 'type' => 'visit', 'payload' => ['participant' => 'ghost'] + $visit];
            }
            ApiError::ensure(MatchEngine::replay($config, [['members' => ['ghost']]], $events)['status'] === 'finished');
        }
    }
}

<?php

namespace App\Services;

use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The darts somebody throws with. A match does not name them: each of them knows when it was in use,
 * and the start of a match says the rest. So matches played offline and before count as well, and a
 * wrong date can be corrected later.
 */
final class Equipment
{
    public const PARTS = ['barrel', 'shaft', 'flight', 'weight'];

    /** How often the same darts can be taken up again. Every time is a condition of its own in the queries. */
    private const MOST_USES = 200;

    /** Both have to fit, see the migration. */
    public static function owned(User $user): Builder
    {
        return DB::table('equipment')->where('user_id', $user->id)->where('player_id', $user->profile()->id);
    }

    /** @return Collection<int, \stdClass> */
    private static function of(User $user, bool $lock = false): Collection
    {
        return self::owned($user)
            ->orderBy('created_at')
            ->orderBy('id')
            ->when($lock, fn ($q) => $q->lockForUpdate())
            ->get()
            ->each(fn ($e) => $e->data = json_decode($e->data, true));
    }

    /**
     * @return list<array<string, mixed>>
     */
    public static function list(User $user): array
    {
        $player = $user->profile()->id;

        return self::of($user)->map(function ($e) use ($player) {
            $uses = array_map(fn ($use) => ['from' => Input::iso($use[0]), 'to' => Input::iso($use[1])], $e->data['uses']);

            return ['id' => $e->id, 'name' => $e->name]
                + array_replace(array_fill_keys(self::PARTS, null), array_intersect_key($e->data, array_flip(self::PARTS)))
                + ['active' => $uses !== [] && end($uses)['to'] === null, 'uses' => $uses, 'figures' => self::figures($player, $e->data['uses'])];
        })->all();
    }

    /**
     * From that moment on these darts are in use, or no longer. What was said about the time after it no longer holds.
     * For those in use already it corrects since when: the ones before them were in use until then.
     */
    public static function use(User $user, string $id, string $from, bool $active): void
    {
        $all = self::of($user, true);
        $chosen = $all->firstWhere('id', $id);
        abort_if($chosen === null, 404);
        if (! $active) {
            // Others may have been taken up on another device in the meantime. They stay in use.
            $all = collect([$chosen]);
        }
        $last = $active ? last($chosen->data['uses']) : false;
        $since = $last && $last[1] === null && $last[0] < $from ? $last[0] : null;
        foreach ($all as $e) {
            $uses = [];
            foreach ($e->data['uses'] as [$start, $end]) {
                if ($since !== null && $e->id === $id && $start === $since) {
                    continue;
                }
                if ($since !== null && $end === $since) {
                    $end = $from;
                }
                if ($start < $from) {
                    $uses[] = [$start, $end === null || $end > $from ? $from : $end];
                }
            }
            if ($active && $e->id === $id) {
                ApiError::ensure(count($uses) < self::MOST_USES, 'equipment_full', 409);
                $uses[] = [$from, null];
            }
            if ($uses !== $e->data['uses']) {
                DB::table('equipment')->where('id', $e->id)->update(['data' => json_encode(['uses' => $uses] + $e->data)]);
            }
        }
    }

    /** Only the matches that were played with it. */
    public static function filter(Builder $matches, User $user, string $id): void
    {
        $e = self::of($user)->firstWhere('id', $id);
        abort_if($e === null, 404);
        self::during($matches, $e->data['uses']);
    }

    /**
     * @param  list<array{string, string|null}>  $uses
     */
    private static function during(Builder $matches, array $uses): void
    {
        $matches->where(function ($q) use ($uses) {
            // Never used: no match at all rather than all of them.
            $q->whereNull('matches.id');
            foreach ($uses as [$from, $to]) {
                $q->orWhere(fn ($q) => $q
                    ->where('matches.started_at', '>=', $from)
                    ->when($to !== null, fn ($q) => $q->where('matches.started_at', '<', $to)));
            }
        });
    }

    /**
     * What can be compared between darts. X01 only, except for the number of matches.
     *
     * @param  list<array{string, string|null}>  $uses
     * @return array<string, int|float|null>
     */
    private static function figures(string $player, array $uses): array
    {
        $base = DB::table('matches')
            ->join('match_participants as p', 'p.match_id', 'matches.id')
            ->where('p.player_id', $player)
            ->where('p.consent', 'accepted')
            ->where('matches.status', 'finished');
        self::during($base, $uses);
        $s = $base->clone()
            ->where('matches.mode', 'x01')
            ->join('match_visits as v', 'v.participant_id', 'p.id')
            ->selectRaw(
                'sum(score) as points,sum(darts_thrown) as thrown,
                 sum(case when round_no<=3 then score end) as early_points,
                 sum(case when round_no<=3 then darts_thrown end) as early_darts,
                 sum(case when score=180 then 1 else 0 end) as maximums,
                 sum(double_attempts) as attempts,
                 count(case when double_attempts is not null then checkout end) as hits')
            ->firstOrFail();

        return [
            'matches' => $base->count(),
            'darts' => (int) $s->thrown,
            'average' => $s->thrown ? 3 * $s->points / $s->thrown : null,
            'first9' => $s->early_darts ? 3 * $s->early_points / $s->early_darts : null,
            'count180' => (int) $s->maximums,
            'checkoutHits' => (int) $s->hits,
            'checkoutAttempts' => (int) $s->attempts,
        ];
    }
}

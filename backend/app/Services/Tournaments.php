<?php

namespace App\Services;

use App\Game\Draw;
use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Policies\MatchPolicy;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Only the draw is stored. Everything else follows from the matches that belong to it: whoever takes
 * back a result or deletes a match also changes the table and who comes next. `data` holds `names` of
 * the entrants, `times` (league), `third` (knockout) and `walkovers`, the winners by fixture of what is not played.
 */
final class Tournaments
{
    public const KINDS = ['knockout', 'league'];

    /** Whoever takes part or created it. */
    public static function visible(User $u): Builder
    {
        $q = DB::table('tournaments');

        return $u->role === 'admin' ? $q : $q->where(fn ($q) => $q
            ->where('created_by', $u->id)
            ->orWhereIn('id', DB::table('tournament_players as t')
                ->join('players as a', 'a.id', 't.player_id')
                ->where('a.user_id', $u->id)
                ->select('t.tournament_id')));
    }

    public static function manages(User $u, \stdClass $t): bool
    {
        return $u->role === 'admin' || $u->id === $t->created_by;
    }

    /**
     * @return list<array{name: string|null, members: list<array{playerId: string, name: string}>}>
     */
    private static function entrants(\stdClass $t, mixed $data): array
    {
        $entrants = array_map(fn ($name) => ['name' => $name, 'members' => []], $data['names']);
        foreach (DB::table('tournament_players as t')
            ->leftJoin('players as a', 'a.id', 't.player_id')
            ->where('t.tournament_id', $t->id)
            ->orderBy('t.entrant')
            ->orderBy('t.position')
            ->get(['t.entrant', 't.player_id', 'a.name']) as $p) {
            $entrants[$p->entrant]['members'][] = ['playerId' => $p->player_id, 'name' => $p->name ?? '–'];
        }

        return $entrants;
    }

    /**
     * @param  list<string>  $players
     */
    private static function key(array $players): string
    {
        sort($players);

        return implode(' ', $players);
    }

    /**
     * Every round with who plays, the match and who has won.
     *
     * @param  list<array{name: string|null, members: list<array{playerId: string, name: string}>}>  $entrants
     * @return list<list<array<string, mixed>>>
     */
    private static function rounds(\stdClass $t, mixed $data, array $entrants, bool $lock = false): array
    {
        $keys = array_map(fn ($e) => self::key(array_column($e['members'], 'playerId')), $entrants);
        $matches = DB::table('matches')
            ->where('tournament_id', $t->id)
            ->where('status', '!=', 'aborted')
            ->orderBy('started_at')
            ->orderBy('id')
            ->when($lock, fn ($q) => $q->lockForUpdate())
            ->get(['id', 'fixture', 'status', 'winner_side', 'summary']);
        $sides = [];
        foreach (DB::table('match_participants')->whereIn('match_id', $matches->pluck('id'))->orderBy('side')->when($lock, fn ($q) => $q->lockForUpdate())->get(['match_id', 'side', 'player_id']) as $p) {
            $sides[$p->match_id][$p->side][] = $p->player_id;
        }
        $played = [];
        foreach ($matches as $m) {
            $played[$m->fixture][] = [$m, array_map(self::key(...), $sides[$m->id] ?? [])];
        }
        $sets = json_decode($t->config, true)['format']['sets'] > 1;
        $won = $lost = [];
        $rounds = $t->kind === 'knockout' ? Draw::knockout(count($entrants), $data['third']) : Draw::league(count($entrants), $data['times']);
        foreach ($rounds as &$round) {
            foreach ($round as &$f) {
                $pair = array_map(fn ($source) => match (true) {
                    is_int($source) => $source,
                    isset($source['winnerOf']) => $won[$source['winnerOf']] ?? null,
                    default => $lost[$source['loserOf']] ?? null,
                }, $f['sides']);
                $from = array_map(fn ($source) => is_int($source) ? null : $source, $f['sides']);
                $f = ['id' => $f['id'], 'entrants' => $pair, 'from' => $from, 'match' => null, 'score' => null, 'legs' => null, 'winner' => null, 'walkover' => false];
                if (in_array(null, $pair, true)) {
                    continue;
                }
                $expected = [$keys[$pair[0]], $keys[$pair[1]]];
                foreach ($played[$f['id']] ?? [] as [$m, $found]) {
                    // After a correction somebody else may have come this far. Their match is another one.
                    $turned = $found === array_reverse($expected);
                    if ($found !== $expected && ! $turned) {
                        continue;
                    }
                    $summary = json_decode($m->summary, true);
                    $f['match'] = ['id' => $m->id, 'status' => $m->status];
                    $f['legs'] = array_column($summary, 'legsTotal');
                    $f['score'] = $sets ? array_column($summary, 'setsWon') : $f['legs'];
                    if ($m->status === 'finished' && $m->winner_side !== null) {
                        $f['winner'] = $turned ? 1 - $m->winner_side : $m->winner_side;
                    }
                    if ($turned) {
                        $f['legs'] = array_reverse($f['legs']);
                        $f['score'] = array_reverse($f['score']);
                    }
                    break;
                }
                $walkover = array_search($data['walkovers'][$f['id']] ?? null, $pair, true);
                if ($f['match'] === null && $walkover !== false) {
                    $f['winner'] = $walkover;
                    $f['walkover'] = true;
                }
                if ($f['winner'] !== null) {
                    $won[$f['id']] = $pair[$f['winner']];
                    $lost[$f['id']] = $pair[1 - $f['winner']];
                }
            }
        }

        return $rounds;
    }

    /**
     * Wins, then the difference of legs, then legs won. Who is equal in all of it shares a place.
     *
     * @param  list<list<array<string, mixed>>>  $rounds
     * @return list<array<string, int>>
     */
    private static function standings(int $entrants, array $rounds): array
    {
        $table = [];
        for ($i = 0; $i < $entrants; $i++) {
            $table[] = ['entrant' => $i, 'played' => 0, 'won' => 0, 'lost' => 0, 'legsWon' => 0, 'legsLost' => 0];
        }
        foreach (array_merge(...$rounds) as $f) {
            if ($f['winner'] === null) {
                continue;
            }
            foreach ($f['entrants'] as $side => $entrant) {
                $table[$entrant]['played']++;
                $table[$entrant][$side === $f['winner'] ? 'won' : 'lost']++;
                $table[$entrant]['legsWon'] += $f['legs'][$side] ?? 0;
                $table[$entrant]['legsLost'] += $f['legs'][1 - $side] ?? 0;
            }
        }
        $rank = fn ($row) => [$row['won'], $row['legsWon'] - $row['legsLost'], $row['legsWon']];
        usort($table, fn ($a, $b) => $rank($b) <=> $rank($a) ?: $a['entrant'] <=> $b['entrant']);
        foreach ($table as $i => &$row) {
            $row['place'] = $i && $rank($row) === $rank($table[$i - 1]) ? $table[$i - 1]['place'] : $i + 1;
        }

        return $table;
    }

    /**
     * @return array<string, mixed>
     */
    public static function resource(\stdClass $t, User $u, bool $detail = true): array
    {
        $data = json_decode($t->data, true);
        $entrants = self::entrants($t, $data);
        $rounds = self::rounds($t, $data, $entrants);
        $open = array_filter(array_merge(...$rounds), fn ($f) => $f['winner'] === null);
        $standings = $t->kind === 'league' ? self::standings(count($entrants), $rounds) : null;
        $winner = null;
        if (! $open) {
            $last = end($rounds);
            $final = end($last);
            $winner = match (true) {
                $standings === null => $final['entrants'][$final['winner']],
                // Two at the top share the win.
                $standings[1]['place'] === 1 => null,
                default => $standings[0]['entrant'],
            };
        }
        $base = [
            'id' => $t->id,
            'name' => $t->name,
            'kind' => $t->kind,
            'config' => json_decode($t->config, true),
            'createdAt' => Input::iso($t->created_at),
            'finished' => ! $open,
            'winner' => $winner,
            'entrants' => $entrants,
        ];
        if (! $detail) {
            return $base;
        }
        $ids = array_column(array_filter(array_column(array_merge(...$rounds), 'match')), 'id');
        $visible = array_flip(MatchPolicy::visible($u)->whereIn('id', $ids)->pluck('id')->all());
        foreach ($rounds as &$round) {
            foreach ($round as &$f) {
                unset($f['legs']);
                // The result is for everybody in the tournament, the match itself only for who may see it anyway.
                if ($f['match'] !== null && ! isset($visible[$f['match']['id']])) {
                    $f['match']['id'] = null;
                }
            }
        }

        return $base + ['canManage' => self::manages($u, $t), 'rounds' => $rounds, 'standings' => $standings];
    }

    /**
     * Whether a match that is about to be created is the one of a fixture. If it no longer is, because
     * another device was faster or a result has changed, it is played all the same, outside the tournament.
     *
     * @param  array<mixed>  $d
     * @param  list<list<string>>  $sides  Players by side.
     * @return array{tournament_id: string|null, fixture: string|null}
     */
    public static function link(User $u, array $d, array $sides): array
    {
        $none = ['tournament_id' => null, 'fixture' => null];
        $t = isset($d['tournament']) ? self::visible($u)->where('id', $d['tournament']['id'])->lockForUpdate()->first() : null;
        if ($t === null || $d['context'] !== 'match' || Input::canonical($d['config']) !== Input::canonical(json_decode($t->config, true))) {
            return $none;
        }
        $data = json_decode($t->data, true);
        $entrants = self::entrants($t, $data);
        foreach (array_merge(...self::rounds($t, $data, $entrants, true)) as $f) {
            if ($f['id'] !== $d['tournament']['fixture'] || $f['match'] !== null || $f['winner'] !== null || in_array(null, $f['entrants'], true)) {
                continue;
            }
            $expected = array_map(fn ($e) => self::key(array_column($entrants[$e]['members'], 'playerId')), $f['entrants']);
            $found = array_map(self::key(...), $sides);
            if ($found === $expected || $found === array_reverse($expected)) {
                return ['tournament_id' => $t->id, 'fixture' => $f['id']];
            }
        }

        return $none;
    }

    /** Nobody plays this one: the winner goes on without a match. null takes it back. */
    public static function walkover(\stdClass $t, string $fixture, ?int $side): void
    {
        $data = json_decode($t->data, true);
        foreach (array_merge(...self::rounds($t, $data, self::entrants($t, $data), true)) as $f) {
            if ($f['id'] !== $fixture) {
                continue;
            }
            ApiError::ensure($f['match'] === null && ! in_array(null, $f['entrants'], true), 'fixture_closed', 409);
            unset($data['walkovers'][$fixture]);
            if ($side !== null) {
                $data['walkovers'][$fixture] = $f['entrants'][$side];
            }
            DB::table('tournaments')->where('id', $t->id)->update(['data' => json_encode($data)]);

            return;
        }
        abort(404);
    }

    public static function delete(string $id): void
    {
        DB::table('matches')->where('tournament_id', $id)->increment('revision', 1, ['tournament_id' => null, 'fixture' => null]);
        DB::table('tournaments')->where('id', $id)->delete();
    }
}

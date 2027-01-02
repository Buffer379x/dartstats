<?php

namespace App\Services;

use App\Game\Draw;
use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Policies\MatchPolicy;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Only the draw is stored. Everything else follows from the matches that belong to it: whoever takes
 * back a result or deletes a match also changes the table and who comes next. `data` holds `names` of
 * the entrants, `times` (league), `third` (knockout) and `walkovers`, winner and loser by fixture of what is not played.
 *
 * A league goes on with a new season, a tournament of its own with the same `league_id`. That ends the one before.
 * Results of it that arrive later still count there.
 */
final class Tournaments
{
    public const KINDS = ['knockout', 'league'];

    /** Whoever takes part or created it, in a league in any of its seasons. */
    public static function visible(User $u): Builder
    {
        return $u->role === 'admin' ? DB::table('tournaments') : DB::table('tournaments')->where(fn ($q) => $q
            ->whereIn('id', self::own($u)->select('id'))
            ->orWhereIn('league_id', self::own($u)->whereNotNull('league_id')->select('league_id')));
    }

    /** Whoever takes part in this very one or created it. Only they start its matches. */
    private static function own(User $u): Builder
    {
        return $u->role === 'admin' ? DB::table('tournaments') : DB::table('tournaments')->where(fn ($q) => $q
            ->where('created_by', $u->id)
            ->orWhereIn('id', DB::table('tournament_players as t')
                ->join('players as a', 'a.id', 't.player_id')
                ->where('a.user_id', $u->id)
                ->select('t.tournament_id')));
    }

    /**
     * The newest season of each league.
     *
     * @param  Collection<int, \stdClass>  $tournaments
     * @return array<string, int>
     */
    private static function seasons(Collection $tournaments): array
    {
        return DB::table('tournaments')
            ->whereIn('league_id', $tournaments->pluck('league_id')->filter()->unique())
            ->orderBy('season')
            ->pluck('season', 'league_id')
            ->all();
    }

    public static function manages(User $u, \stdClass $t): bool
    {
        return $u->role === 'admin' || $u->id === $t->created_by;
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
     * Entrants and rounds of each tournament. A round lists who plays, the match and who has won.
     *
     * @param  Collection<int, \stdClass>  $tournaments
     * @return array<string, array{list<array{name: string|null, members: list<array{playerId: string, name: string}>}>, list<list<array<string, mixed>>>}>
     */
    private static function load(Collection $tournaments, bool $lock = false): array
    {
        $ids = $tournaments->pluck('id');
        $entrants = $tournaments->mapWithKeys(fn ($t) => [$t->id => array_map(fn ($name) => ['name' => $name, 'members' => []], json_decode($t->data, true)['names'])])->all();
        // Locked like the matches: a guest merged right now must be the same person in both.
        $entered = DB::table('tournament_players')
            ->whereIn('tournament_id', $ids)
            ->orderBy('entrant')
            ->orderBy('position')
            ->when($lock, fn ($q) => $q->lockForUpdate())
            ->get(['tournament_id', 'entrant', 'player_id']);
        $names = DB::table('players')->whereIn('id', $entered->pluck('player_id')->unique())->pluck('name', 'id');
        foreach ($entered as $p) {
            $entrants[$p->tournament_id][$p->entrant]['members'][] = ['playerId' => $p->player_id, 'name' => $names[$p->player_id] ?? '–'];
        }
        $matches = DB::table('matches')
            ->whereIn('tournament_id', $ids)
            ->where('status', '!=', 'aborted')
            ->orderBy('started_at')
            ->orderBy('id')
            ->when($lock, fn ($q) => $q->lockForUpdate())
            ->get(['id', 'tournament_id', 'fixture', 'status', 'winner_side', 'summary']);
        $sides = $played = [];
        foreach ($matches->pluck('id')->chunk(500) as $chunk) {
            foreach (DB::table('match_participants')->whereIn('match_id', $chunk)->orderBy('side')->when($lock, fn ($q) => $q->lockForUpdate())->get(['match_id', 'side', 'player_id']) as $p) {
                $sides[$p->match_id][$p->side][] = $p->player_id;
            }
        }
        foreach ($matches as $m) {
            $played[$m->tournament_id][$m->fixture][] = [$m, array_map(self::key(...), $sides[$m->id] ?? [])];
        }

        return $tournaments->mapWithKeys(fn ($t) => [$t->id => [$entrants[$t->id], self::rounds($t, $entrants[$t->id], $played[$t->id] ?? [])]])->all();
    }

    /**
     * @param  list<array{name: string|null, members: list<array{playerId: string, name: string}>}>  $entrants
     * @param  array<string, list<array{\stdClass, array<string>}>>  $played  Matches with the players of each side, by fixture.
     * @return list<list<array<string, mixed>>>
     */
    private static function rounds(\stdClass $t, array $entrants, array $played): array
    {
        $data = json_decode($t->data, true);
        $keys = array_map(fn ($e) => self::key(array_column($e['members'], 'playerId')), $entrants);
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
                $walkover = $data['walkovers'][$f['id']] ?? null;
                // Decided for these two. After a correction it may be another pair.
                if ($f['match'] === null && ($walkover === $pair || $walkover === array_reverse($pair))) {
                    $f['winner'] = $walkover === $pair ? 0 : 1;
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

        return self::ranked($table);
    }

    /**
     * @template T of array<string, mixed>
     *
     * @param  list<T>  $table
     * @return list<T&array{place: int}>
     */
    private static function ranked(array $table): array
    {
        $rank = fn ($row) => [$row['won'], $row['legsWon'] - $row['legsLost'], $row['legsWon']];
        usort($table, fn ($a, $b) => $rank($b) <=> $rank($a));
        foreach ($table as $i => &$row) {
            $row['place'] = $i && $rank($row) === $rank($table[$i - 1]) ? $table[$i - 1]['place'] : $i + 1;
        }

        return $table;
    }

    /**
     * @param  Collection<int, \stdClass>  $tournaments
     * @return list<array<string, mixed>>
     */
    public static function list(Collection $tournaments): array
    {
        $loaded = self::load($tournaments);
        $newest = self::seasons($tournaments);

        return $tournaments->map(fn ($t) => self::summary($t, $newest, ...$loaded[$t->id]))->values()->all();
    }

    /**
     * All seasons of a league, the newest first, and the table over all of them. Whoever plays in the
     * same line-up is the same entrant.
     *
     * @return array{seasons: list<array<string, mixed>>, total: list<array<string, mixed>>}
     */
    public static function league(string $id): array
    {
        $tournaments = DB::table('tournaments')->where('league_id', $id)->orderByDesc('season')->get();
        $seasons = self::list($tournaments);
        $total = [];
        foreach (self::load($tournaments) as $i => [$entrants, $rounds]) {
            $season = $seasons[$tournaments->search(fn ($t) => $t->id === $i)];
            foreach (self::standings(count($entrants), $rounds) as $row) {
                $entrant = $entrants[$row['entrant']];
                $key = self::key(array_column($entrant['members'], 'playerId'));
                $total[$key] ??= $entrant + ['seasons' => 0, 'titles' => 0, 'played' => 0, 'won' => 0, 'lost' => 0, 'legsWon' => 0, 'legsLost' => 0];
                $total[$key]['seasons']++;
                $total[$key]['titles'] += (int) ($season['winner'] === $row['entrant']);
                foreach (['played', 'won', 'lost', 'legsWon', 'legsLost'] as $figure) {
                    $total[$key][$figure] += $row[$figure];
                }
            }
        }

        return ['seasons' => $seasons, 'total' => self::ranked(array_values($total))];
    }

    /**
     * When somebody won a tournament or a season, alone or in a pair, the oldest first. Like all figures of a player
     * it takes matches they agreed to: without one, or with one they declined, it is no title of theirs.
     *
     * @return list<string>
     */
    public static function titles(string $player): array
    {
        $tournaments = DB::table('tournaments')->whereIn('id', DB::table('tournament_players')->where('player_id', $player)->select('tournament_id'))->orderBy('id')->get();
        $newest = self::seasons($tournaments);
        $played = $own = [];
        foreach (self::load($tournaments) as $id => [$entrants, $rounds]) {
            $winner = self::summary($tournaments->firstWhere('id', $id), $newest, $entrants, $rounds)['winner'];
            if ($winner === null || ! in_array($player, array_column($entrants[$winner]['members'], 'playerId'), true)) {
                continue;
            }
            // Only those that count: after a correction a final may have been played in vain.
            foreach (array_merge(...$rounds) as $f) {
                if (($f['match']['status'] ?? null) === 'finished') {
                    $played[$id][] = $f['match']['id'];
                    if (in_array($winner, $f['entrants'], true)) {
                        $own[$id][] = $f['match']['id'];
                    }
                }
            }
        }
        $times = [];
        $consents = [];
        foreach (array_chunk(array_merge([], ...array_values($played)), 500) as $chunk) {
            $times += DB::table('matches')->whereIn('id', $chunk)->pluck('started_at', 'id')->all();
            $consents += DB::table('match_participants')->whereIn('match_id', $chunk)->where('player_id', $player)->pluck('consent', 'match_id')->all();
        }
        $titles = [];
        foreach ($own as $id => $matches) {
            // A match can have been deleted since the tournament was read.
            $at = array_intersect_key($times, array_flip($played[$id]));
            if ($at !== [] && array_filter($matches, fn ($match) => ($consents[$match] ?? null) !== 'accepted') === []) {
                $titles[] = max($at);
            }
        }
        sort($titles);

        return $titles;
    }

    /**
     * @param  array<string, int>  $newest  The newest season by league.
     * @param  list<array{name: string|null, members: list<array{playerId: string, name: string}>}>  $entrants
     * @param  list<list<array<string, mixed>>>  $rounds
     * @return array<string, mixed>
     */
    private static function summary(\stdClass $t, array $newest, array $entrants, array $rounds): array
    {
        $finished = ($t->league_id !== null && $newest[$t->league_id] > $t->season)
            || ! array_filter(array_merge(...$rounds), fn ($f) => $f['winner'] === null);
        $standings = $t->kind === 'league' ? self::standings(count($entrants), $rounds) : null;
        $winner = null;
        if ($finished) {
            $last = end($rounds);
            $final = end($last);
            $winner = match (true) {
                $standings === null => $final['entrants'][$final['winner']],
                // Two at the top share the win.
                $standings[1]['place'] === 1 => null,
                default => $standings[0]['entrant'],
            };
        }

        return [
            'id' => $t->id,
            'name' => $t->name,
            'kind' => $t->kind,
            'config' => json_decode($t->config, true),
            'createdAt' => Input::iso($t->created_at),
            'season' => $t->season,
            'finished' => $finished,
            'winner' => $winner,
            'entrants' => $entrants,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function resource(\stdClass $t, User $u): array
    {
        [$entrants, $rounds] = self::load(collect([$t]))[$t->id];
        $newest = self::seasons(collect([$t]));
        $data = ['latest' => $t->league_id !== null && $newest[$t->league_id] === $t->season, 'canManage' => self::manages($u, $t), 'standings' => $t->kind === 'league' ? self::standings(count($entrants), $rounds) : null]
            + self::summary($t, $newest, $entrants, $rounds);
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

        return $data + ['rounds' => $rounds];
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
        $t = isset($d['tournament']) ? self::own($u)->where('id', $d['tournament']['id'])->lockForUpdate()->first() : null;
        if ($t === null || $d['context'] !== 'match' || Input::canonical($d['config']) !== Input::canonical(json_decode($t->config, true))) {
            return $none;
        }
        [$entrants, $rounds] = self::load(collect([$t]), true)[$t->id];
        foreach (array_merge(...$rounds) as $f) {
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

    /**
     * @param  array<mixed>  $d  Checked before.
     * @param  array<string, mixed>  $more  League and season.
     */
    public static function insert(array $d, array $more, User $u): void
    {
        DB::table('tournaments')->insert($more + [
            'id' => $d['id'],
            'name' => $d['name'],
            'kind' => $d['kind'],
            'config' => json_encode($d['config']),
            'data' => json_encode([
                'names' => array_column($d['entrants'], 'name'),
                'times' => $d['times'] ?? 1,
                'third' => $d['third'] ?? false,
                'walkovers' => (object) [],
            ]),
            'created_by' => $u->id,
            'created_at' => Input::now(),
        ]);
        foreach ($d['entrants'] as $i => $entrant) {
            foreach ($entrant['playerIds'] as $j => $player) {
                DB::table('tournament_players')->insert(['tournament_id' => $d['id'], 'player_id' => $player, 'entrant' => $i, 'position' => $j]);
            }
        }
    }

    /**
     * Nobody plays this one: the winner goes on without a match. null takes it back.
     *
     * @param  array<mixed>  $shown  The pair it was decided for.
     */
    public static function walkover(\stdClass $t, string $fixture, ?int $side, array $shown): void
    {
        $data = json_decode($t->data, true);
        foreach (array_merge(...self::load(collect([$t]), true)[$t->id][1]) as $f) {
            if ($f['id'] !== $fixture) {
                continue;
            }
            ApiError::ensure($f['match'] === null && ! in_array(null, $f['entrants'], true) && $f['entrants'] === $shown, 'fixture_closed', 409);
            unset($data['walkovers'][$fixture]);
            if ($side !== null) {
                $data['walkovers'][$fixture] = [$f['entrants'][$side], $f['entrants'][1 - $side]];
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

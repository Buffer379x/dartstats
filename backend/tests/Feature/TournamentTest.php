<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\PlayerData;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class TournamentTest extends TestCase
{
    use RefreshDatabase;

    private const CONFIG = ['mode' => 'x01', 'start' => 100, 'in' => 'straight', 'out' => 'double', 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]];

    private function as(User $user): static
    {
        return $this->flushSession()->actingAs($user);
    }

    /**
     * @param  list<User>  $users
     * @return array<string, mixed>
     */
    private function tournament(array $users, array $change = []): array
    {
        return $this->postJson('/api/v1/tournaments', $change + [
            'id' => (string) Str::uuid(),
            'name' => 'Freitag',
            'kind' => 'knockout',
            'config' => self::CONFIG,
            'entrants' => array_map(fn ($u) => ['name' => null, 'playerIds' => [$u->profile()->id]], $users),
        ])->assertOk()->json();
    }

    private function create(array $t, string $fixture, User $one, User $two, array $change = []): array
    {
        $this->travel(1)->minutes();
        $body = $change + [
            'id' => (string) Str::uuid(),
            'context' => 'match',
            'config' => $t['config'],
            'sides' => array_map(fn ($u) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $u->profile()->id]]], [$one, $two]),
            'startedAt' => now()->toISOString(),
            'deviceId' => 'one',
            'tournament' => ['id' => $t['id'], 'fixture' => $fixture],
        ];
        $match = $this->postJson('/api/v1/matches', $body)->assertOk()->json();
        // Repeated after an older version has refused the tournament.
        unset($body['tournament']);
        $this->postJson('/api/v1/matches', $body)->assertOk()->assertJsonPath('tournament', $match['tournament']);

        return $match;
    }

    /** The first one wins with the first two darts. */
    private function win(array $match, int $version = 0): void
    {
        $this->postJson('/api/v1/matches/'.$match['id'].'/events', ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => $version, 'events' => [[
            'id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => now()->toISOString(),
            'payload' => ['participant' => $match['sides'][0]['members'][0]['id'], 'kind' => 'total', 'total' => 100, 'dartsUsed' => 2],
        ]]])->assertOk()->assertJsonPath('status', 'finished');
    }

    private function fixtures(array $t): array
    {
        return array_column(array_merge(...$this->getJson('/api/v1/tournaments/'.$t['id'])->assertOk()->json('rounds')), null, 'id');
    }

    public function test_a_knockout_follows_its_matches(): void
    {
        [$a, $b, $c, $d, $stranger] = User::factory(5)->create();
        $t = $this->as($a)->tournament([$a, $b, $c, $d], ['third' => true]);
        $this->assertSame([0, 3], $t['rounds'][0][0]['entrants']);
        $this->assertSame([null, null], $t['rounds'][1][1]['entrants']);
        $this->assertSame(['winnerOf' => 'r1-1'], $t['rounds'][1][1]['from'][0]);
        $this->assertSame([false, null, null], [$t['finished'], $t['winner'], $t['standings']]);

        $m = $this->create($t, 'r1-1', $d, $a);
        $this->assertSame(['id' => $t['id'], 'fixture' => 'r1-1'], $m['tournament']);
        $this->assertSame('live', $this->fixtures($t)['r1-1']['match']['status']);
        // It is being played already, and nobody has come to the final yet. What does not fit is an ordinary match.
        $this->assertNull($this->create($t, 'r1-1', $a, $d)['tournament']);
        $this->assertNull($this->create($t, 'r2-1', $a, $b)['tournament']);
        $this->assertNull($this->create($t, 'r1-2', $b, $a)['tournament']);
        $this->assertNull($this->create($t, 'r1-2', $b, $c, ['config' => ['start' => 99] + self::CONFIG])['tournament']);
        $this->win($m);
        $f = $this->fixtures($t);
        $this->assertSame([1, [0, 1], [3, null], [0, null]], [$f['r1-1']['winner'], $f['r1-1']['score'], $f['r2-1']['entrants'], $f['third']['entrants']]);

        $this->win($semi = $this->create($t, 'r1-2', $b, $c));
        $this->win($this->create($t, 'third', $c, $a));
        $this->win($this->create($t, 'r2-1', $b, $d));
        $this->getJson('/api/v1/tournaments/'.$t['id'])->assertJsonPath('finished', true)->assertJsonPath('winner', 1);
        $this->getJson('/api/v1/tournaments')->assertJsonPath('0.winner', 1)->assertJsonMissingPath('0.rounds');
        $titles = fn (User $u) => collect($this->getJson('/api/v1/players/'.$u->profile()->id.'/achievements')->json())->firstWhere('kind', 'titles');
        $this->assertSame([1, null], [$titles($b)['value'], $titles($b)['tiers'][0]['reached']['matchId']]);
        $this->assertStringStartsWith(now()->format('Y-m-d\TH:i'), $titles($b)['tiers'][0]['reached']['date']);
        $this->assertNull($titles($d)['value']);
        // Whoever does not want a match to count has no title from it either.
        $own = DB::table('match_participants')->where('match_id', $semi['id'])->where('player_id', $b->profile()->id);
        $own->update(['consent' => 'declined']);
        $this->assertNull($titles($b)['value']);
        $own->update(['consent' => 'accepted']);

        // The matches of others stay theirs, the results are for everybody in the tournament.
        $f = $this->as($d)->fixtures($t);
        $this->assertSame([['id' => null, 'status' => 'finished'], [1, 0]], [$f['r1-2']['match'], $f['r1-2']['score']]);
        $this->assertNotNull($f['r1-1']['match']['id']);
        $this->deleteJson('/api/v1/tournaments/'.$t['id'])->assertForbidden();
        $this->as($stranger)->getJson('/api/v1/tournaments/'.$t['id'])->assertNotFound();
        $this->getJson('/api/v1/tournaments')->assertExactJson([]);

        // Without the semifinal nobody has reached the final, and its match no longer counts there.
        $this->as($a)->deleteJson('/api/v1/matches/'.$semi['id'])->assertNoContent();
        $f = $this->fixtures($t);
        $this->assertSame([null, [3, null], null], [$f['r1-2']['match'], $f['r2-1']['entrants'], $f['r2-1']['match']]);
        $this->win($this->create($t, 'r1-2', $c, $b));
        $f = $this->fixtures($t);
        $this->assertSame([[3, 2], null], [$f['r2-1']['entrants'], $f['r2-1']['match']]);

        $this->deleteJson('/api/v1/tournaments/'.$t['id'])->assertNoContent();
        $this->getJson('/api/v1/matches/'.$m['id'])->assertOk()->assertJsonPath('tournament', null);
    }

    public function test_a_league_goes_on_with_a_new_season(): void
    {
        [$a, $b, $c, $d] = User::factory(4)->create();
        $first = $this->as($a)->tournament([$a, $b], ['kind' => 'league']);
        $this->assertSame([1, true, false], [$first['season'], $first['latest'], $first['finished']]);
        $late = $this->create($first, 'r1-1', $b, $a);
        $next = fn (array $t, array $users, string $kind = 'league') => $this->postJson('/api/v1/tournaments', [
            'id' => (string) Str::uuid(), 'name' => 'Liga', 'kind' => $kind, 'config' => self::CONFIG, 'previous' => $t['id'],
            'entrants' => array_map(fn ($u) => ['name' => null, 'playerIds' => [$u->profile()->id]], $users),
        ]);
        $this->as($b);
        $next($first, [$a, $b])->assertForbidden();
        $this->as($d);
        $next($first, [$d, $b])->assertNotFound();
        $this->as($a);
        $next($first, [$a, $b], 'knockout')->assertUnprocessable();
        $second = $next($first, [$c, $a])->assertOk()->assertJsonPath('season', 2)->json();
        $next($first, [$a, $b])->assertConflict()->assertJsonPath('code', 'season_exists');

        // The first season is over, whatever was still open. The result that comes in now counts for it.
        $url = '/api/v1/tournaments/'.$first['id'];
        $this->getJson($url)->assertJsonPath('finished', true)->assertJsonPath('winner', null)->assertJsonPath('latest', false);
        $this->win($late);
        $this->getJson($url)->assertJsonPath('winner', 1);
        $this->win($this->create($second, 'r1-1', $c, $a));
        $this->getJson('/api/v1/tournaments')->assertJsonCount(1)->assertJsonPath('0.id', $second['id']);

        // Whoever plays in one season sees the league, nobody else does.
        foreach ([$b, $c] as $member) {
            $league = $this->as($member)->getJson($url.'/seasons')->assertOk()->json();
            $this->assertSame([2, 1], array_column($league['seasons'], 'season'));
            $of = fn ($key) => array_column($league['total'], $key);
            $this->assertSame([[1, 1, 3], [1, 1, 0], [1, 1, 0]], [$of('place'), $of('titles'), $of('won')]);
            $this->assertSame($a->profile()->id, $league['total'][2]['members'][0]['playerId']);
            $this->assertSame([2, 2, 2], [$league['total'][2]['seasons'], $league['total'][2]['played'], $league['total'][2]['lost']]);
        }
        $this->as($d)->getJson($url.'/seasons')->assertNotFound();

        // Who only played in another season watches this one.
        $third = $this->as($a)->postJson('/api/v1/tournaments', [
            'id' => (string) Str::uuid(), 'name' => 'Liga', 'kind' => 'league', 'config' => self::CONFIG, 'previous' => $second['id'],
            'entrants' => array_map(fn ($u) => ['name' => null, 'playerIds' => [$u->profile()->id]], [$a, $c]),
        ])->assertOk()->json();
        $this->as($b)->getJson('/api/v1/tournaments/'.$third['id'])->assertOk();
        $this->assertNull($this->create($third, 'r1-1', $a, $c)['tournament']);
        $this->as($a)->deleteJson('/api/v1/tournaments/'.$third['id'])->assertNoContent();

        // Without the second season the first one is open again.
        $this->as($a)->deleteJson('/api/v1/tournaments/'.$second['id'])->assertNoContent();
        $this->getJson($url)->assertJsonPath('latest', true);
        $cup = $this->tournament([$a, $b]);
        $this->assertSame([null, false], [$cup['season'], $cup['latest']]);
        $this->getJson('/api/v1/tournaments/'.$cup['id'].'/seasons')->assertNotFound();

        // A league goes on without its first season, and nobody gets into it with the id of that one.
        $next($first, [$a, $c])->assertOk();
        $this->deleteJson($url)->assertNoContent();
        $this->as($b)->postJson('/api/v1/tournaments', [
            'id' => $first['id'], 'name' => 'x', 'kind' => 'league', 'config' => self::CONFIG,
            'entrants' => array_map(fn ($u) => ['name' => null, 'playerIds' => [$u->profile()->id]], [$b, $d]),
        ])->assertConflict()->assertJsonPath('code', 'id_conflict');
        $other = $this->tournament([$b, $d], ['kind' => 'league']);
        $this->postJson('/api/v1/tournaments', [
            'id' => $first['id'], 'name' => 'x', 'kind' => 'league', 'config' => self::CONFIG, 'previous' => $other['id'],
            'entrants' => array_map(fn ($u) => ['name' => null, 'playerIds' => [$u->profile()->id]], [$b, $d]),
        ])->assertConflict()->assertJsonPath('code', 'id_conflict');
    }

    public function test_a_walkover_counts_only_for_the_pair_it_was_decided_for(): void
    {
        [$a, $b, $c, $keeper] = User::factory(4)->create();
        $t = $this->as($a)->tournament([$a, $b, $c]);
        $semi = $this->create($t, 'r1-2', $b, $c);
        $this->win($semi);
        $url = '/api/v1/tournaments/'.$t['id'].'/walkovers/r2-1';
        $this->putJson($url, ['winner' => 0, 'entrants' => [0, 1]])->assertOk()->assertJsonPath('winner', 0);
        $this->deleteJson('/api/v1/matches/'.$semi['id'])->assertNoContent();
        $second = $this->create($t, 'r1-2', $c, $b);
        $this->win($second);
        $f = $this->fixtures($t)['r2-1'];
        $this->assertSame([[0, 2], null, false], [$f['entrants'], $f['winner'], $f['walkover']]);
        $this->putJson($url, ['winner' => 0, 'entrants' => [0, 1]])->assertConflict();

        // Who only enters the score learns nothing about the tournament.
        $this->putJson('/api/v1/matches/'.$second['id'].'/scorekeepers', ['userIds' => [$keeper->id]])->assertOk();
        $this->as($keeper)->getJson('/api/v1/matches/'.$second['id'])->assertOk()->assertJsonPath('tournament', null);
    }

    public function test_a_league_has_a_table_and_knows_walkovers(): void
    {
        [$a, $b, $c] = User::factory(3)->create();
        $t = $this->as($a)->tournament([$a, $b, $c], ['kind' => 'league']);
        $this->assertSame([1, 1, 1], array_column($t['standings'], 'place'));
        $of = fn (int $x, int $y) => collect($this->fixtures($t))->first(fn ($f) => $f['entrants'] === [$x, $y] || $f['entrants'] === [$y, $x]);
        $this->win($this->create($t, $of(0, 1)['id'], $a, $b));
        $url = '/api/v1/tournaments/'.$t['id'].'/walkovers/';
        $this->putJson($url.$of(0, 1)['id'], ['winner' => 0, 'entrants' => $of(0, 1)['entrants']])->assertConflict()->assertJsonPath('code', 'fixture_closed');
        $open = $of(1, 2);
        $this->as($b)->putJson($url.$open['id'], ['winner' => 0, 'entrants' => $open['entrants']])->assertForbidden();
        $this->as($a)->putJson($url.'r9-9', ['winner' => 0, 'entrants' => [0, 1]])->assertNotFound();
        $side = array_search(1, $open['entrants'], true);
        $this->putJson($url.$open['id'], ['winner' => $side, 'entrants' => [0, 1]])->assertConflict();
        $this->putJson($url.$open['id'], ['winner' => $side, 'entrants' => $open['entrants']])->assertOk();
        $this->assertSame([$side, true, null], [$of(1, 2)['winner'], $of(1, 2)['walkover'], $of(1, 2)['match']]);
        $this->win($this->create($t, $of(0, 2)['id'], $c, $a));
        // One win each. Ben has none of his legs, so he is last.
        $now = $this->getJson('/api/v1/tournaments/'.$t['id'])->assertJsonPath('finished', true)->assertJsonPath('winner', 2)->json('standings');
        $this->assertSame([[2, 1, 1, 0], [0, 2, 1, 1], [1, 3, 0, 1]], array_map(fn ($r) => [$r['entrant'], $r['place'], $r['legsWon'], $r['legsLost']], $now));
        $this->putJson($url.$open['id'], ['winner' => null, 'entrants' => $open['entrants']])->assertOk()->assertJsonPath('finished', false);
    }

    public function test_a_merged_guest_goes_on_as_the_account(): void
    {
        [$a, $b] = User::factory(2)->create();
        $guest = (string) Str::uuid();
        $this->as($a)->postJson('/api/v1/players', ['id' => $guest, 'name' => 'Gast'])->assertOk();
        $t = $this->tournament([$a], ['entrants' => [['name' => null, 'playerIds' => [$a->profile()->id]], ['name' => null, 'playerIds' => [$guest]]]]);
        $this->as($b)->getJson('/api/v1/tournaments/'.$t['id'])->assertNotFound();
        PlayerData::merge($guest, $b->profile()->id, true);
        $this->getJson('/api/v1/tournaments/'.$t['id'])->assertOk()->assertJsonPath('entrants.1.members.0.name', $b->profile()->name);
        // Anybody in the tournament may start a match of it.
        $this->assertNotNull($this->create($t, 'r1-1', $b, $a)['tournament']);

        $this->as($a)->postJson('/api/v1/players', ['id' => $twice = (string) Str::uuid(), 'name' => 'Noch ein Gast'])->assertOk();
        $this->tournament([$b], ['entrants' => [['name' => null, 'playerIds' => [$b->profile()->id]], ['name' => null, 'playerIds' => [$twice]]]]);
        $this->expectExceptionMessage('claim_conflict');
        PlayerData::merge($twice, $b->profile()->id, true);
    }

    public function test_only_what_can_be_played_is_accepted(): void
    {
        [$a, $b, $c] = User::factory(3)->create();
        $id = fn (User ...$u) => ['name' => null, 'playerIds' => array_map(fn ($u) => $u->profile()->id, $u)];
        $valid = ['id' => (string) Str::uuid(), 'name' => 'x', 'kind' => 'league', 'config' => self::CONFIG, 'entrants' => [$id($a), $id($b)]];
        $this->as($a);
        foreach ([
            ['entrants' => [$id($a)]],
            ['entrants' => [$id($a), $id($a)]],
            ['entrants' => [$id($a, $b), $id($c)]],
            ['entrants' => [$id($a), ['name' => null, 'playerIds' => [(string) Str::uuid()]]]],
            ['kind' => 'other'],
            ['config' => ['mode' => 'highscore', 'rounds' => 7, 'format' => self::CONFIG['format']]],
            ['config' => ['start' => 1] + self::CONFIG],
            ['times' => 3],
        ] as $change) {
            $this->postJson('/api/v1/tournaments', $change + $valid)->assertUnprocessable();
        }
        $this->postJson('/api/v1/tournaments', $valid)->assertOk();
        // The same request once more, and somebody else with the same id.
        $this->postJson('/api/v1/tournaments', $valid)->assertOk();
        $this->as($b)->postJson('/api/v1/tournaments', $valid)->assertNotFound();
        $this->assertSame(1, DB::table('tournaments')->count());
    }
}

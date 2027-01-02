<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Bots;
use App\Services\PlayerData;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class GhostTest extends TestCase
{
    use RefreshDatabase;

    const X100 = ['mode' => 'x01', 'start' => 100, 'in' => 'straight', 'out' => 'double'];

    /**
     * @param  list<list<string>>  $sides  player ids
     * @return array<mixed>
     */
    private function match(array $sides, array $rules = self::X100, int $legs = 1, string $context = 'training'): array
    {
        return [
            'id' => (string) Str::uuid(), 'deviceId' => 'one', 'startedAt' => now()->toISOString(), 'context' => $context,
            'sides' => array_map(fn ($side) => ['name' => null, 'members' => array_map(fn ($p) => ['id' => (string) Str::uuid(), 'playerId' => $p], $side)], $sides),
            'config' => $rules + ['format' => ['type' => 'first_to', 'legs' => $legs, 'sets' => 1]],
        ];
    }

    /** @param list<array{int, list<string>|array<string, mixed>}> $visits side and darts, or the whole entry */
    private function play(array $match, array $visits, string $status = 'finished'): void
    {
        $this->postJson('/api/v1/matches', $match)->assertOk();
        $events = array_map(fn ($v) => [
            'id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => now()->toISOString(),
            'payload' => ['participant' => $match['sides'][$v[0]]['members'][0]['id']] + (array_is_list($v[1]) ? ['kind' => 'darts', 'darts' => $v[1]] : $v[1]),
        ], $visits);
        $this->postJson("/api/v1/matches/{$match['id']}/events", ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events])
            ->assertOk()->assertJsonPath('status', $status);
    }

    private function guest(): string
    {
        $id = (string) Str::uuid();
        $this->postJson('/api/v1/players', ['id' => $id, 'name' => 'Cleo'])->assertOk();

        return $id;
    }

    public function test_the_ghost_throws_the_own_legs_that_were_played_to_the_end(): void
    {
        $me = User::factory()->create()->profile();
        $this->actingAs(User::findOrFail($me->user_id));
        $this->getJson('/api/v1/me/ghosts')->assertOk()->assertExactJson([]);
        $other = $this->guest();

        $this->travel(-100)->days();
        $total = ['kind' => 'total', 'total' => 60];
        // Five darts, entered as sums with a bust. What was not recorded stays that way.
        $this->play($this->match([[$me->id], [$other]], context: 'match'), [
            [0, $total], [1, ['S1', 'S1', 'S1']],
            [0, ['kind' => 'total', 'total' => null, 'bust' => true, 'dartsUsed' => 1]], [1, ['S1', 'S1', 'S1']],
            [0, ['kind' => 'total', 'total' => 40, 'dartsUsed' => 1, 'doubleAttempts' => 1]],
        ]);
        $this->travelBack();
        // Two darts, then a leg that the other one wins, then four darts.
        $this->play($this->match([[$me->id], [$other]], legs: 2), [
            [0, ['T20', 'D20']],
            [1, ['S20', 'S20', 'S20']], [0, ['S1', 'S1', 'S1']], [1, ['D20']],
            [0, ['S20', 'S20', 'S20']], [1, ['S1', 'S1', 'S1']], [0, ['D20']],
        ]);
        // Nothing of this counts: lost, a team, other rules that were not played to the end.
        $this->play($this->match([[$me->id], [$other]]), [[0, ['S20', 'S20', 'S20']], [1, ['T20', 'D20']]]);
        $team = $this->match([[$me->id, $this->guest()], [$other]]);
        $this->play($team, [[0, ['T20', 'D20']]]);
        $this->play($this->match([[$me->id]], ['start' => 200] + self::X100), [[0, ['T20', 'T20', 'S20']]], 'live');

        $ghosts = $this->getJson('/api/v1/me/ghosts')->assertOk()->assertJsonCount(1)->json();
        $this->assertEquals(self::X100, $ghosts[0]['config']);
        $legs = $ghosts[0]['legs'];
        $by = array_column($ghosts[0]['kinds'], 'legs', 'kind');
        $this->assertSame(['random', 'best', 'recent', 'months1'], array_keys($by));
        $this->assertSame(3, $ghosts[0]['total']);
        $random = $by['random'];
        sort($random);
        $this->assertSame([0, 1, 2], $random);
        $darts = fn ($kind) => array_map(fn ($i) => $legs[$i]['darts'], $by[$kind]);
        $this->assertSame([2, 4, 5], $darts('best'));
        $this->assertSame([4, 2, 5], $darts('recent'));
        $this->assertSame([5], $darts('months1'));
        $this->assertEquals([['kind' => 'darts', 'darts' => ['T20', 'D20']]], $legs[$by['best'][0]]['visits']);
        $this->assertEquals([
            $total,
            ['kind' => 'total', 'total' => null, 'bust' => true, 'dartsUsed' => 1],
            ['kind' => 'total', 'total' => 40, 'dartsUsed' => 1, 'doubleAttempts' => 1],
        ], array_map(fn ($v) => array_diff_key($v, $v['total'] === 60 || $v['total'] === null ? ['doubleAttempts' => 0] : []), $legs[$by['months1'][0]]['visits']));

        // To choose from: every leg, and whom it was played against.
        $choose = fn (array $more = []) => $this->getJson('/api/v1/me/ghosts/legs?'.http_build_query(['rules' => json_encode($ghosts[0]['config'])] + $more));
        $choose()->assertOk()->assertJsonPath('total', 3)->assertJsonPath('legs.*.darts', [4, 2, 5])->assertJsonPath('legs.0.against', ['Cleo']);
        $choose(['sort' => 'best'])->assertOk()->assertJsonPath('legs.*.darts', [2, 4, 5])->assertJsonPath('legs.0.visits', [['kind' => 'darts', 'darts' => ['T20', 'D20']]]);
        $choose(['offset' => 2])->assertOk()->assertJsonPath('legs.*.darts', [5]);
        $choose(['offset' => 3])->assertOk()->assertExactJson(['legs' => [], 'total' => 3]);
        $choose(['sort' => 'worst'])->assertStatus(422);
        foreach (['{"mode":"cricket"}', '7', '[', '{"mode":"x01","start":1e309}', '{"mode":"x01","start":900}'] as $i => $rules) {
            $answer = $this->getJson('/api/v1/me/ghosts/legs?'.http_build_query(['rules' => $rules]));
            $i < 4 ? $answer->assertStatus(422) : $answer->assertOk()->assertExactJson(['legs' => [], 'total' => 0]);
        }

        // All of it can be entered again, the bust too.
        $again = $this->match([[$me->id], [Bots::GHOST]]) + ['ghost' => ['kind' => 'recent', 'legs' => $legs]];
        $this->postJson('/api/v1/matches', $again)->assertOk();

        // A month is never shorter than it is: on the 31st of March there is no 31st of February.
        DB::table('matches')->where('status', 'finished')->update(['finished_at' => '2027-03-02 12:00:00']);
        $this->travelTo('2027-03-31 12:00:00');
        $this->assertNotContains('months1', array_column($this->getJson('/api/v1/me/ghosts')->json('0.kinds'), 'kind'));

        // Only the own ones, and only while they count.
        $this->flushSession()->actingAs(User::factory()->create());
        $this->getJson('/api/v1/me/ghosts')->assertOk()->assertExactJson([]);
        $choose()->assertOk()->assertJsonPath('total', 0);
        DB::table('match_participants')->where('player_id', $me->id)->update(['consent' => 'declined']);
        $this->flushSession()->actingAs(User::findOrFail($me->user_id));
        $this->getJson('/api/v1/me/ghosts')->assertOk()->assertExactJson([]);
    }

    public function test_every_leg_offered_can_be_thrown_again(): void
    {
        $user = User::factory()->create();
        $me = $user->profile()->id;
        $this->actingAs($user);
        $other = $this->guest();
        $miss = ['M', 'M', 'M'];
        // A tie-break, which the ghost leaves out.
        $this->play($this->match([[$me], [$other]], ['mode' => 'highscore', 'rounds' => 1]), [
            [0, ['kind' => 'total', 'total' => 60]], [1, ['T20', 'M', 'M']], [0, ['S20', 'M', 'M']], [1, $miss],
        ]);
        $this->play($this->match([[$me], [$other]], ['mode' => 'shanghai', 'rounds' => 3]), [[0, ['S1', 'M', 'M']], [1, $miss], [0, ['S2', 'D2', 'T2']]]);
        // Every visit without a hit halves.
        $this->play($this->match([[$me], [$other]], ['mode' => 'halveit']), array_merge([[0, ['S15', 'M', 'M']], [1, $miss]], ...array_fill(0, 7, [[0, $miss], [1, $miss]]), ...[[[0, ['SB', 'M', 'M']], [1, $miss]]]));
        // The other one ends this leg before all rounds are played.
        $this->play($this->match([[$me], [$other]], ['mode' => 'shanghai', 'rounds' => 7]), [[0, $miss], [1, ['S1', 'D1', 'T1']]]);
        $clock = [];
        foreach ([['S1', 'S2', 'S3'], ['S4', 'S5', 'S6'], ['S7', 'S8', 'S9'], ['S10', 'S11', 'S12'], ['S13', 'S14', 'S15'], ['S16', 'S17', 'S18'], ['S19', 'S20', 'SB']] as $darts) {
            array_push($clock, [0, $darts], [1, $miss]);
        }
        $this->play($this->match([[$me], [$other]], ['mode' => 'clock', 'hit' => 'any']), array_slice($clock, 0, -1));

        $ghosts = $this->getJson('/api/v1/me/ghosts')->assertOk()->assertJsonCount(4)->json();
        $results = [];
        foreach ($ghosts as $g) {
            $results[$g['config']['mode']] = [$g['legs'][0]['result'], count($g['legs'][0]['visits'])];
            $match = $this->match([[$me], [Bots::GHOST]], $g['config']) + ['ghost' => ['kind' => 'best', 'legs' => $g['legs']]];
            $this->postJson('/api/v1/matches', $match)->assertOk()
                ->assertJsonPath('sides.1.members.0.type', 'bot')
                ->assertJsonPath('sides.1.members.0.name', 'Ghost');
            $this->assertEquals($match['ghost'], $this->getJson("/api/v1/matches/{$match['id']}")->assertOk()->json('ghost'));
            // Repeating an upload is no conflict.
            $this->postJson('/api/v1/matches', $match)->assertOk();
        }
        $this->assertEquals(['clock' => [21, 7], 'shanghai' => [13, 2], 'highscore' => [60, 1], 'halveit' => [26, 9]], $results);
        $this->getJson('/api/v1/matches?status=live')->assertOk()->assertJsonMissingPath('data.0.ghost');
    }

    public function test_a_ghost_needs_legs_that_fit_the_match(): void
    {
        $user = User::factory()->create();
        $me = $user->profile()->id;
        $this->actingAs($user);
        $leg = ['date' => now()->toISOString(), 'result' => 2, 'darts' => 2, 'visits' => [['kind' => 'darts', 'darts' => ['T20', 'D20']]]];
        $ghost = fn (array $leg) => ['ghost' => ['kind' => 'best', 'legs' => [$leg]]];
        $with = $this->match([[$me], [Bots::GHOST]]);
        $refused = [
            $with,
            $this->match([[$me], [$this->guest()]]) + $ghost($leg),
            $with + ['ghost' => []],
            $with + $ghost(['visits' => array_fill(0, 501, $leg['visits'][0])] + $leg),
            $with + ['ghost' => ['kind' => 'best', 'legs' => []]],
            $with + ['ghost' => ['kind' => 'other', 'legs' => [$leg]]],
            $with + $ghost(['visits' => []] + $leg),
            $with + $ghost(['visits' => [['kind' => 'darts', 'darts' => ['T20', 'D19', 'M']]]] + $leg),
            $with + $ghost(['visits' => [...$leg['visits'], ...$leg['visits']]] + $leg),
            $with + $ghost(['visits' => ['T20']] + $leg),
            $this->match([[$me], [Bots::GHOST]], context: 'match') + $ghost($leg),
            $this->match([[Bots::GHOST]]) + $ghost($leg),
            $this->match([[$me, $this->guest()], [Bots::GHOST, $this->guest()]]) + $ghost($leg),
            $this->match([[$me], [Bots::GHOST]], ['mode' => 'cricket', 'variant' => 'noscore']) + $ghost($leg),
        ];
        foreach ($refused as $i => $match) {
            $this->assertSame(422, $this->postJson('/api/v1/matches', $match)->status(), "case $i");
        }
        $this->assertDatabaseCount('matches', 0);
        $this->getJson('/api/v1/players/'.Bots::GHOST.'/stats')->assertNotFound();
        $this->assertNotContains(Bots::GHOST, array_column($this->getJson('/api/v1/players')->json(), 'id'));

        // Resetting takes the copies out of matches with others. One only against the ghost goes.
        $alone = $with + $ghost($leg);
        $shared = $this->match([[$me], [$this->guest()], [Bots::GHOST]]) + $ghost($leg);
        $this->play($alone, [[0, ['S20', 'S20', 'S20']], [1, ['T20', 'D20']]]);
        $this->play($shared, [[0, ['T20', 'D20']]]);
        // A guest has no account, and neither has whoever created a match and was deleted since.
        DB::table('matches')->where('id', $shared['id'])->update(['created_by' => null]);
        PlayerData::reset($this->guest());
        $this->assertSame(0, DB::table('matches')->whereNull('ghost')->count());
        DB::table('matches')->where('id', $shared['id'])->update(['created_by' => $user->id]);
        PlayerData::reset($me);
        $this->assertSame([$shared['id']], DB::table('matches')->whereNull('ghost')->pluck('id')->all());
        $this->assertDatabaseCount('matches', 1);
    }

    public function test_the_last_match_is_the_same_on_every_device_and_gone_after_a_reset(): void
    {
        $user = User::factory()->create();
        $me = $user->profile()->id;
        $this->actingAs($user);
        $last = fn () => $this->getJson('/api/v1/me/last-match');
        $last()->assertNoContent();
        $other = $this->guest();

        $this->travel(-3)->hours();
        $this->play($this->match([[$me], [$other]], context: 'match'), [[0, ['T20', 'D20']]]);
        $this->travel(1)->hours();
        $legs = $this->getJson('/api/v1/me/ghosts')->json('0.legs');
        $ghost = $this->match([[$me], [Bots::GHOST]], legs: 2) + ['ghost' => ['kind' => 'chosen', 'legs' => $legs]];
        $this->play($ghost, [[0, ['T20', 'D20']], [1, ['T20', 'D20']], [0, ['T20', 'D20']]]);
        $this->travelBack();
        // An exercise is started from the training screen, and the match of somebody else is theirs.
        $this->play($this->match([[$me]], ['start' => 200] + self::X100), [[0, ['T20', 'T20', 'S20']]], 'live');
        $friend = User::factory()->create();
        $this->flushSession()->actingAs($friend);
        $last()->assertNoContent();
        $this->play($this->match([[$friend->profile()->id], [$me]], context: 'match'), [[0, ['T20', 'D20']]]);

        $this->flushSession()->actingAs($user);
        $last()->assertOk()->assertExactJson([
            'startedAt' => $ghost['startedAt'], 'playedAt' => $this->getJson("/api/v1/matches/{$ghost['id']}")->json('finishedAt'), 'config' => $ghost['config'], 'remote' => false, 'ghost' => $ghost['ghost'],
            'sides' => [['name' => null, 'playerIds' => [$me]], ['name' => null, 'playerIds' => [Bots::GHOST]]],
        ]);
        $this->deleteJson("/api/v1/matches/{$ghost['id']}")->assertNoContent();
        $last()->assertJsonPath('sides.1.playerIds', [$other])->assertJsonPath('ghost', null);

        // While it is running it is what was entered last that counts, and before that its beginning.
        $running = $this->match([[$me], [$other]], context: 'match');
        $this->postJson('/api/v1/matches', $running)->assertOk();
        $last()->assertJsonPath('startedAt', $running['startedAt'])->assertJsonPath('playedAt', $running['startedAt']);
        $this->deleteJson("/api/v1/matches/{$running['id']}")->assertNoContent();

        // That one stays for the guest, but not for the one who wants to begin anew.
        PlayerData::reset($me);
        $this->assertDatabaseCount('matches', 3);
        $last()->assertNoContent();
    }
}

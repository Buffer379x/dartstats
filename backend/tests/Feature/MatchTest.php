<?php

namespace Tests\Feature;

use App\Game\MatchEngine;
use App\Models\User;
use App\Services\Accounts;
use App\Services\PlayerStats;
use App\Services\Projection;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class MatchTest extends TestCase
{
    use RefreshDatabase;

    private function setupGame(User ...$players): array
    {
        return [
            'id' => (string) Str::uuid(),
            'config' => [
                'mode' => 'x01',
                'start' => 100,
                'in' => 'straight',
                'out' => 'double',
                'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1],
            ],
            'sides' => array_map(fn ($u) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $u->profile()->id]]], $players),
            'deviceId' => 'one',
            'startedAt' => now()->toISOString(),
            'context' => 'match',
        ];
    }

    private function event(string $p, array $data): array
    {
        return [
            'id' => (string) Str::uuid(),
            'createdAt' => now()->toISOString(),
            'type' => 'visit',
            'payload' => ['participant' => $p, 'kind' => isset($data['total']) ? 'total' : 'darts'] + $data,
        ];
    }

    public function test_competing_writes_enforce_version_and_unique_sequence_across_lease_takeover(): void
    {
        [$a,$b,$c,$keeper] = User::factory(4)->create();
        $game = $this->setupGame($a, $b);
        $url = '/api/v1/matches/'.$game['id'];
        $this->getJson($url)->assertUnauthorized();
        $this->flushSession()->actingAs($a)->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('leaseEpoch', 1);
        $this->postJson('/api/v1/matches', $game)->assertOk();
        $this->postJson('/api/v1/matches', ['deviceId' => 'other'] + $game)->assertConflict();
        $this->flushSession()->actingAs($c)->getJson($url)->assertNotFound();
        $this->flushSession()->actingAs($b)->getJson($url)->assertOk()->assertJsonPath('permissions.score', false);
        $this->postJson($url.'/claim', ['deviceId' => 'two'])->assertForbidden();
        $this->flushSession()->actingAs($a)->putJson($url.'/scorekeepers', ['userIds' => [$keeper->id]])->assertOk();
        $v = $this->event($game['sides'][0]['members'][0]['id'], ['total' => 60]);
        $d = ['events' => [$v], 'deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0];
        $this->postJson($url.'/events', $d)->assertOk()->assertJsonPath('version', 1);
        $conflicting = $d;
        $conflicting['events'][0]['payload']['total'] = 40;
        $this->postJson($url.'/events', $conflicting)->assertConflict()->assertJsonPath('code', 'id_conflict');
        $this->postJson($url.'/events', ['events' => [['id' => (string) Str::uuid()] + $v]] + $d)
            ->assertConflict()
            ->assertJsonPath('code', 'version_conflict')
            ->assertJsonPath('match.version', 1);
        $this->flushSession()
            ->actingAs($keeper)
            ->postJson($url.'/claim', ['deviceId' => 'two'])
            ->assertOk()
            ->assertJsonPath('leaseEpoch', 2);
        $this->deleteJson($url)->assertForbidden();
        $this->flushSession()->actingAs($a)->postJson($url.'/events', $d)->assertOk();
        $this->postJson($url.'/events', ['events' => [['id' => (string) Str::uuid()] + $v]] + $d)
            ->assertConflict()
            ->assertJsonPath('code', 'lease_lost');
        $this->flushSession()->actingAs(User::factory()->create(['role' => 'admin']))->getJson($url)->assertOk();
        $row = (array) DB::table('match_events')->first();
        unset($row['id']);
        $row['event_id'] = (string) Str::uuid();
        $this->expectException(UniqueConstraintViolationException::class);
        DB::table('match_events')->insert($row);
    }

    public function test_in_a_remote_match_everybody_enters_their_own_visits(): void
    {
        [$a, $b, $stranger] = User::factory(3)->create();
        $guest = (string) Str::uuid();
        DB::table('players')->insert(['id' => $guest, 'name' => 'Kim', 'created_by' => $a->id]);
        $game = ['remote' => true] + $this->setupGame($a, $b);
        $url = '/api/v1/matches/'.$game['id'];
        $this->actingAs($a)->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('remote', true)->assertJsonPath('scorekeepers', []);
        // A server that did not know the field is asked again without it.
        $this->postJson('/api/v1/matches', ['remote' => false] + $game)->assertOk()->assertJsonPath('remote', true);
        $this->flushSession()->actingAs($b)->postJson($url.'/claim', ['deviceId' => 'two'])->assertOk()->assertJsonPath('leaseEpoch', 2);
        $visit = $this->event($game['sides'][0]['members'][0]['id'], ['total' => 26]);
        $this->postJson($url.'/events', ['deviceId' => 'two', 'leaseEpoch' => 2, 'baseVersion' => 0, 'events' => [$visit]])->assertOk();
        $this->deleteJson($url)->assertForbidden();

        // Taking part is no permission to end it for everybody or to show it to strangers.
        $this->postJson($url.'/abort', ['deviceId' => 'two', 'leaseEpoch' => 2])->assertForbidden();
        $this->postJson('/api/v1/me/board', ['matchId' => $game['id']])->assertForbidden();
        $this->flushSession()->actingAs($a)->postJson('/api/v1/me/board', ['matchId' => $game['id']])->assertOk();

        $this->putJson($url.'/scorekeepers', ['userIds' => [$b->id]])->assertOk();
        $this->flushSession()->actingAs($b)->postJson('/api/v1/me/board', ['matchId' => $game['id']])->assertOk();
        $this->flushSession()->actingAs($a);

        // Taking over what one has seen fails once it has changed, and then changes nothing.
        $this->postJson($url.'/claim', ['deviceId' => 'one', 'version' => 0])->assertConflict()->assertJsonPath('code', 'version_conflict')->assertJsonPath('match.version', 1);
        $this->postJson($url.'/claim', ['deviceId' => 'one', 'version' => 1, 'leaseEpoch' => 1])->assertConflict()->assertJsonPath('code', 'lease_lost');
        $this->assertDatabaseHas('matches', ['id' => $game['id'], 'lease_epoch' => 2, 'controller_device_id' => 'two']);
        $this->postJson($url.'/claim', ['deviceId' => 'one', 'version' => 1, 'leaseEpoch' => 2])->assertOk()->assertJsonPath('leaseEpoch', 3);
        $this->flushSession()->actingAs($stranger)->postJson($url.'/claim', ['deviceId' => 'x'])->assertNotFound();

        // With one account there is nobody to take turns with.
        $alone = ['remote' => true] + $this->setupGame($a);
        $alone['sides'][] = ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $guest]]];
        $this->flushSession()->actingAs($a)->postJson('/api/v1/matches', $alone)->assertOk()->assertJsonPath('remote', false)->assertJsonPath('scorekeepers', []);
    }

    public function test_a_remote_match_begins_once_everybody_has_agreed(): void
    {
        [$a, $b, $c, $stranger] = User::factory(4)->create();
        $signIn = fn (User $u) => $this->flushSession()->actingAs($u);
        $game = ['remote' => true, 'invite' => true] + $this->setupGame($a, $b, $c);
        $url = '/api/v1/matches/'.$game['id'];
        $signIn($a)->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('waiting', true)
            ->assertJsonPath('sides.0.members.0.consent', 'accepted')->assertJsonPath('sides.1.members.0.consent', 'pending');
        $this->postJson('/api/v1/matches', Arr::except($game, 'invite'))->assertOk()->assertJsonPath('waiting', true);
        $visit = $this->event($game['sides'][0]['members'][0]['id'], ['total' => 26]);
        $batch = ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => [$visit]];
        $this->postJson($url.'/events', $batch)->assertConflict()->assertJsonPath('code', 'match_waiting');
        $this->getJson('/api/v1/matches?status=live')->assertJsonPath('data.0.waiting', true)->assertJsonPath('data.0.invitedBy', null);

        $signIn($b)->postJson($url.'/claim', ['deviceId' => 'two'])->assertConflict()->assertJsonPath('code', 'match_waiting');
        $this->getJson('/api/v1/matches?status=live')->assertJsonPath('data.0.invitedBy', $a->profile()->name);
        $this->putJson($url.'/participation', ['consent' => 'accepted'])->assertNoContent();
        $this->getJson($url)->assertJsonPath('waiting', true)->assertJsonPath('revision', 2);
        $signIn($stranger)->putJson($url.'/participation', ['consent' => 'accepted'])->assertNotFound();
        $signIn($c)->putJson($url.'/participation', ['consent' => 'accepted'])->assertNoContent();
        $this->getJson($url.'/changes?version=0&revision=2')->assertOk()->assertJsonPath('meta.waiting', false);
        $signIn($a)->postJson($url.'/events', $batch)->assertOk();

        // Changing one's mind about the statistics later does not end the match.
        $signIn($b)->putJson($url.'/participation', ['consent' => 'declined'])->assertNoContent();
        $this->getJson($url)->assertJsonPath('status', 'live');

        // One no, and nobody waits any longer.
        $second = ['remote' => true, 'invite' => true] + $this->setupGame($a, $b, $c);
        $url = '/api/v1/matches/'.$second['id'];
        $signIn($a)->postJson('/api/v1/matches', $second)->assertOk();
        $signIn($c)->putJson($url.'/participation', ['consent' => 'declined'])->assertNoContent();
        $signIn($b)->putJson($url.'/participation', ['consent' => 'accepted'])->assertNoContent();
        $this->getJson($url)->assertJsonPath('status', 'aborted')->assertJsonPath('waiting', false)->assertJsonPath('sides.2.members.0.consent', 'declined');

        // Withdrawn by whoever has set it up. In the same place nobody is asked.
        $third = ['remote' => true, 'invite' => true] + $this->setupGame($a, $b);
        $signIn($a)->postJson('/api/v1/matches', $third)->assertOk();
        // From another of the host's devices: nothing has been entered yet.
        $this->postJson("/api/v1/matches/$third[id]/abort", ['deviceId' => 'two', 'leaseEpoch' => 1])->assertOk()->assertJsonPath('waiting', false);
        $this->postJson('/api/v1/matches', ['invite' => true] + $this->setupGame($a, $b))->assertOk()->assertJsonPath('waiting', false)
            ->assertJsonPath('sides.1.members.0.consent', 'accepted');
    }

    public function test_a_waiting_match_when_something_changes_around_it(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        [$a, $b, $c] = User::factory(3)->create();
        $signIn = fn (User $u) => $this->flushSession()->actingAs($u);
        $invite = function (User ...$players) use ($signIn) {
            $game = ['remote' => true, 'invite' => true] + $this->setupGame(...$players);
            $signIn($players[0])->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('waiting', true);

            return $game;
        };
        // The one that waits is found even when there is a page of others.
        $game = $invite($a, $b);
        $url = '/api/v1/matches/'.$game['id'];
        $signIn($b)->getJson('/api/v1/matches?status=live&invited=1')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $game['id']);
        $signIn($a)->getJson('/api/v1/matches?status=live&invited=1')->assertJsonCount(0, 'data');

        // A version from before this has played it without asking. Then an answer is only about the statistics.
        DB::table('matches')->where('id', $game['id'])->update(['version' => 1]);
        $signIn($b)->getJson($url)->assertJsonPath('waiting', false);
        $this->getJson('/api/v1/matches?status=live&invited=1')->assertJsonCount(0, 'data');
        $this->putJson($url.'/participation', ['consent' => 'declined'])->assertNoContent();
        $this->getJson($url)->assertJsonPath('status', 'live');

        // Others may enter for somebody and have to learn what that player wants.
        $revision = $this->getJson($url)->json('revision');
        $this->patchJson('/api/v1/me', ['settings' => ['confirmVisits' => 'remote']])->assertOk();
        $this->getJson($url)->assertJsonPath('revision', $revision + 1)->assertJsonPath('sides.1.members.0.confirm', true);
        $this->patchJson('/api/v1/me', ['settings' => ['confirmVisits' => 'remote', 'theme' => 'dark']])->assertOk();
        $this->getJson($url)->assertJsonPath('revision', $revision + 1);

        // Whoever takes over the place of a guest is asked as well.
        $guest = (string) Str::uuid();
        $signIn($a)->postJson('/api/v1/players', ['id' => $guest, 'name' => 'Cleo'])->assertOk();
        $game = ['remote' => true, 'invite' => true] + $this->setupGame($a, $b);
        $game['sides'][] = ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $guest]]];
        $this->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('sides.2.members.0.consent', 'accepted');
        $url = '/api/v1/matches/'.$game['id'];
        $signIn($admin)->postJson('/api/v1/me/confirm-password', ['password' => 'password123'])->assertNoContent();
        $this->postJson("/api/v1/players/$guest/merge", ['into' => $c->profile()->id])->assertNoContent();
        $signIn($b)->putJson($url.'/participation', ['consent' => 'accepted'])->assertNoContent();
        $this->getJson($url)->assertJsonPath('waiting', true)->assertJsonPath('sides.2.members.0.consent', 'pending');

        $guest = (string) Str::uuid();
        $signIn($a)->postJson('/api/v1/players', ['id' => $guest, 'name' => 'Dimitri'])->assertOk();
        $other = ['remote' => true, 'invite' => true] + $this->setupGame($a, $b);
        $other['sides'][] = ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $guest]]];
        $this->postJson('/api/v1/matches', $other)->assertOk();
        Accounts::create(['username' => 'dimitri', 'name' => 'Dimitri', 'password' => 'password123'], 'user', $guest);
        $this->getJson("/api/v1/matches/$other[id]")->assertJsonPath('sides.2.members.0.consent', 'pending');

        // Nobody waits for an account that is gone. What it wrote stays, but the next owner of the profile does not get it.
        $this->postJson($url.'/messages', ['id' => (string) Str::uuid(), 'text' => 'Bis gleich'])->assertOk();
        $profile = $b->profile()->id;
        $signIn($admin)->postJson('/api/v1/me/confirm-password', ['password' => 'password123'])->assertNoContent();
        $this->deleteJson('/api/v1/admin/users/'.$b->id)->assertNoContent();
        $signIn($a)->getJson($url)->assertJsonPath('status', 'aborted')->assertJsonPath('waiting', false);
        $this->getJson($url.'/messages')->assertJsonPath('0.text', 'Bis gleich');
        $next = User::factory()->create();
        DB::table('players')->where('user_id', $next->id)->delete();
        DB::table('players')->where('id', $profile)->update(['user_id' => $next->id]);
        $this->assertSame([], json_decode($signIn($next)->get('/api/v1/me/export?format=json')->streamedContent(), true)['messages']);

        // Left behind by a version that deletes matches and knows nothing of their messages.
        DB::table('matches')->where('id', $game['id'])->delete();
        $this->assertDatabaseCount('match_messages', 1);
        $this->artisan('dartstats:prune')->assertSuccessful();
        $this->assertDatabaseEmpty('match_messages');
    }

    public function test_a_declined_rematch_can_be_asked_for_again(): void
    {
        [$a, $b] = User::factory(2)->create();
        $signIn = fn (User $u) => $this->flushSession()->actingAs($u);
        $game = ['remote' => true] + $this->setupGame($a, $b);
        $signIn($a)->postJson('/api/v1/matches', $game)->assertOk();
        $won = $this->event($game['sides'][0]['members'][0]['id'], ['total' => 100, 'dartsUsed' => 2]);
        $this->postJson("/api/v1/matches/$game[id]/events", ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => [$won]])->assertOk();
        $again = fn () => ['remote' => true, 'invite' => true, 'rematchOf' => $game['id']] + $this->setupGame($b, $a);
        $first = $again();
        $this->postJson('/api/v1/matches', $first)->assertOk()->assertJsonPath('waiting', true);
        $signIn($b)->getJson('/api/v1/matches/'.$game['id'])->assertJsonPath('rematch', $first['id']);
        $this->putJson("/api/v1/matches/$first[id]/participation", ['consent' => 'declined'])->assertNoContent();
        $this->getJson('/api/v1/matches/'.$game['id'])->assertJsonPath('rematch', null);
        $this->postJson('/api/v1/matches', $again())->assertOk();
    }

    public function test_players_of_a_remote_match_write_to_each_other(): void
    {
        [$a, $b, $stranger] = User::factory(3)->create();
        $signIn = fn (User $u) => $this->flushSession()->actingAs($u);
        $game = ['remote' => true, 'invite' => true] + $this->setupGame($a, $b);
        $url = "/api/v1/matches/$game[id]/messages";
        $signIn($a)->postJson('/api/v1/matches', $game)->assertOk();
        $this->getJson($url)->assertOk()->assertExactJson([]);
        $hello = ['id' => (string) Str::uuid(), 'text' => 'Gut Dart! 🎯'];
        $first = $this->postJson($url, $hello)->assertOk()->assertJsonPath('name', $a->profile()->name)->assertJsonPath('text', $hello['text'])->json();
        // The answer got lost.
        $this->postJson($url, $hello)->assertOk()->assertExactJson($first);
        $this->postJson($url, ['id' => (string) Str::uuid(), 'text' => ' '])->assertUnprocessable();
        $this->postJson($url, ['id' => (string) Str::uuid(), 'text' => str_repeat('x', 501)])->assertUnprocessable();

        $signIn($b)->postJson($url, $hello)->assertConflict()->assertJsonPath('code', 'id_conflict');
        $this->postJson($url, ['id' => (string) Str::uuid(), 'text' => 'Dir auch'])->assertOk();
        $this->getJson($url)->assertJsonCount(2);
        $this->getJson($url.'?after='.$first['seq'])->assertJsonCount(1)->assertJsonPath('0.text', 'Dir auch')->assertJsonPath('0.playerId', $b->profile()->id);
        $this->getJson("/api/v1/matches/$game[id]")->assertJsonPath('revision', 1);
        $signIn($stranger)->getJson($url)->assertNotFound();
        $this->postJson($url, ['id' => (string) Str::uuid(), 'text' => 'Hallo'])->assertNotFound();
        $export = json_decode($signIn($b)->get('/api/v1/me/export?format=json')->streamedContent(), true);
        $this->assertSame(['Dir auch'], array_column($export['messages'], 'text'));

        // Around one board there is no need to.
        $here = $this->setupGame($a, $b);
        $signIn($a)->postJson('/api/v1/matches', $here)->assertOk();
        $this->postJson("/api/v1/matches/$here[id]/messages", ['id' => (string) Str::uuid(), 'text' => 'Hallo'])->assertUnprocessable();

        $this->deleteJson("/api/v1/matches/$game[id]")->assertNoContent();
        $this->assertDatabaseEmpty('match_messages');
    }

    public function test_whoever_leaves_the_result_takes_the_others_along(): void
    {
        [$a, $b, $c] = User::factory(3)->create();
        $game = ['remote' => true] + $this->setupGame($a, $b);
        $url = "/api/v1/matches/$game[id]";
        $this->actingAs($a)->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('closed', false);
        // Not while it is being played.
        $this->postJson("$url/close")->assertUnprocessable();
        $this->postJson("$url/close", ['version' => 0])->assertNoContent();
        $this->getJson($url)->assertJsonPath('closed', false);
        DB::table('matches')->where('id', $game['id'])->update(['status' => 'finished', 'finished_at' => now()->subHours(2)]);
        $this->postJson("$url/close", ['version' => 0])->assertNoContent();
        $this->getJson($url)->assertJsonPath('closed', false);
        DB::table('matches')->where('id', $game['id'])->update(['finished_at' => now()]);
        $this->flushSession()->actingAs($c)->postJson("$url/close", ['version' => 0])->assertNotFound();
        $before = $this->flushSession()->actingAs($b)->getJson($url)->json('revision');
        // Another end than the one they look at.
        $this->postJson("$url/close", ['version' => 1])->assertNoContent();
        $this->postJson("$url/close", ['version' => 0])->assertNoContent();
        $this->postJson("$url/close", ['version' => 0])->assertNoContent();
        $this->getJson("$url/changes?version=0&revision=$before")->assertOk()->assertJsonPath('meta.closed', true)->assertJsonPath('meta.revision', $before + 1);
    }

    public function test_a_match_tells_who_wants_to_confirm_a_visit(): void
    {
        [$a, $b] = User::factory(2)->create();
        $this->actingAs($b)->getJson('/api/v1/session')->assertJsonPath('user.settings.confirmVisits', 'always');
        $this->patchJson('/api/v1/me', ['settings' => ['confirmVisits' => 'off']])->assertOk();
        $this->flushSession();
        $this->actingAs($a)->patchJson('/api/v1/me', ['settings' => ['confirmVisits' => 'sometimes']])->assertUnprocessable();
        $this->patchJson('/api/v1/me', ['settings' => ['confirmVisits' => 'remote']])->assertOk()->assertJsonPath('settings.confirmVisits', 'remote');
        $this->postJson('/api/v1/matches', $this->setupGame($a, $b))->assertOk()->assertJsonPath('sides.0.members.0.confirm', false);
        $this->postJson('/api/v1/matches', ['remote' => true] + $this->setupGame($a, $b))->assertOk()
            ->assertJsonPath('sides.0.members.0.confirm', true)->assertJsonPath('sides.1.members.0.confirm', false);
    }

    public function test_atomic_finish_consent_stats_and_reopen(): void
    {
        [$a,$b] = User::factory(2)->create();
        $this->flushSession()->actingAs($b)->patchJson('/api/v1/me', ['settings' => ['consentMode' => 'confirm']])->assertOk();
        $game = $this->setupGame($a, $b);
        $url = '/api/v1/matches/'.$game['id'];
        $stats = '/api/v1/players/'.$a->profile()->id.'/stats';
        $this->flushSession()
            ->actingAs($a)
            ->postJson('/api/v1/matches', $game)
            ->assertOk()
            ->assertJsonPath('sides.1.members.0.consent', 'pending');
        [$p,$q] = array_map(fn ($s) => $s['members'][0]['id'], $game['sides']);
        $one = $this->event($p, ['total' => 60]);
        $two = $this->event($q, ['total' => 30]);
        $three = $this->event($p, ['darts' => ['M', 'D20']]);
        $d = ['events' => [$one, $three], 'baseVersion' => 0, 'leaseEpoch' => 1, 'deviceId' => 'one'];
        $this->postJson($url.'/events', $d)->assertUnprocessable()->assertJsonPath('code', 'wrong_thrower');
        $this->assertDatabaseCount('match_events', 0);
        $this->postJson($url.'/events', ['events' => [$one]] + $d)->assertOk();
        $this->postJson($url.'/events', ['events' => [$one, $two, $three]] + $d)->assertOk()->assertJsonPath('status', 'finished');
        $this->getJson($url.'/changes?version=3&revision=3')->assertNoContent();
        $this->getJson($url.'/changes?version=1&revision=2')->assertJsonCount(2, 'events');
        $this->getJson('/api/v1/matches')->assertJsonCount(1, 'data')->assertJsonPath('data.0.revision', 3);
        $this->getJson($stats)
            ->assertOk()
            ->assertJsonPath('matches.won', 1)
            ->assertJsonPath('legs.bestDarts', 5)
            ->assertJsonPath('x01.average', 60)
            ->assertJsonPath('x01.deviation', 10)
            ->assertJsonPath('checkout.rate', 0.5)
            ->assertJsonPath('checkout.relevantVisits', 2)
            ->assertJsonPath('checkout.recordedVisits', 1)
            ->assertJsonPath('checkout.doubles.0.segment', 20)
            ->assertJsonPath('checkout.doubles.0.darts', ['D20' => 1, 'M' => 1])
            ->assertJsonPath('trend.0.first9', 60)
            ->assertJsonPath('trend.0.first9Darts', 5)
            ->assertJsonPath('trend.0.checkoutHits', 1)
            ->assertJsonPath('trend.0.checkoutAttempts', 2)
            ->assertJsonPath('records.leg.matchId', $game['id'])
            ->assertJsonPath('records.checkout.matchId', $game['id'])
            ->assertJsonPath('darts.M', 1);
        $this->getJson($stats.'?context=training')->assertJsonPath('x01.average', null);
        $other = '/api/v1/players/'.$b->profile()->id.'/stats';
        $this->getJson($other)->assertJsonPath('matches.played', 0);
        // Others see when something was reached, but not in which match.
        $this->flushSession()->actingAs($b)->getJson($stats)
            ->assertJsonPath('records.average.matchId', null)
            ->assertJsonPath('records.average.date', $game['startedAt']);
        $this->putJson($url.'/participation', ['consent' => 'accepted'])->assertNoContent();
        $this->getJson($other)->assertJsonPath('matches.lost', 1);
        $this->putJson($url.'/participation', ['consent' => 'declined'])->assertNoContent();
        $this->getJson($other)->assertJsonPath('matches.lost', 0);
        $this->patchJson('/api/v1/me', ['settings' => ['statsVisibility' => 'private']])->assertOk();
        $this->flushSession()->actingAs($a)->getJson($other)->assertNotFound();
        $undo = ['id' => (string) Str::uuid(), 'type' => 'undo', 'payload' => (object) [], 'createdAt' => now()->toISOString()];
        $this->postJson($url.'/events', ['baseVersion' => 3, 'events' => [$undo]] + $d)->assertOk()->assertJsonPath('status', 'live');
        $this->assertDatabaseCount('match_visits', 0);
        $this->assertDatabaseCount('match_results', 0);
        $this->assertDatabaseCount('match_darts', 0);
    }

    public function test_offline_undo_and_new_checkout_arrive_together(): void
    {
        [$a, $b] = User::factory(2)->create();
        $game = $this->setupGame($a, $b);
        $url = '/api/v1/matches/'.$game['id'];
        [$p, $q] = array_map(fn ($s) => $s['members'][0]['id'], $game['sides']);
        $this->actingAs($a)->postJson('/api/v1/matches', $game)->assertOk();
        $d = ['deviceId' => 'one', 'leaseEpoch' => 1];
        $this->postJson($url.'/events', $d + ['baseVersion' => 0, 'events' => [
            $this->event($p, ['total' => 60]), $this->event($q, ['total' => 26]), $this->event($p, ['darts' => ['D20']]),
        ]])->assertOk()->assertJsonPath('status', 'finished');
        $this->postJson($url.'/events', $d + ['baseVersion' => 3, 'events' => [$this->event($q, ['total' => 26])]])
            ->assertConflict()->assertJsonPath('code', 'match_closed');
        $undo = ['type' => 'undo', 'payload' => (object) []] + $this->event($p, ['total' => 0]);
        $this->postJson($url.'/events', $d + ['baseVersion' => 3, 'events' => [$undo, $this->event($p, ['darts' => ['S20', 'D10']])]])
            ->assertOk()->assertJsonPath('status', 'finished')->assertJsonPath('version', 5);

        // Ben is only a filter for others as long as Ben agreed to the match.
        $stats = '/api/v1/players/'.$a->profile()->id.'/stats?opponent='.$b->profile()->id;
        DB::table('match_participants')->update(['consent' => 'accepted']);
        $this->getJson($stats)->assertJsonPath('matches.played', 1);
        $this->flushSession()->actingAs($b)->putJson($url.'/participation', ['consent' => 'declined'])->assertNoContent();
        $this->getJson($stats)->assertJsonPath('matches.played', 0);

        $a->delete();
        $this->assertDatabaseHas('matches', ['id' => $game['id'], 'created_by' => null]);
    }

    public function test_guest_claim_conflict_and_reassignment(): void
    {
        [$a,$b,$c] = User::factory(3)->create();
        $id = (string) Str::uuid();
        $guest = ['id' => $id, 'name' => 'Guest'];
        $this->actingAs($a)->postJson('/api/v1/players', $guest)->assertOk();
        $this->postJson('/api/v1/players', $guest)->assertJsonPath('canManage', true)->assertJsonPath('userId', null);
        $this->getJson('/api/v1/players')->assertJsonFragment(['userId' => $a->id]);
        $game = $this->setupGame($a, $b);
        $game['sides'][0]['members'][0]['playerId'] = $id;
        $this->flushSession()->actingAs($b)->patchJson('/api/v1/players/'.$id, ['name' => 'Other'])->assertForbidden();
        $this->postJson('/api/v1/matches', $game)->assertOk();
        $url = '/api/v1/players/'.$id.'/claims';
        $claim = $this->postJson($url)->assertOk()->json('id');
        $this->postJson("/api/v1/claims/$claim/approve")->assertForbidden();
        $this->flushSession()
            ->actingAs($a)
            ->postJson("/api/v1/claims/$claim/approve")
            ->assertConflict()
            ->assertJsonPath('code', 'claim_conflict');
        $this->postJson("/api/v1/claims/$claim/reject")->assertNoContent();
        $claim = $this->flushSession()->actingAs($c)->postJson($url)->assertOk()->json('id');
        $this->flushSession()->actingAs($a)->postJson("/api/v1/claims/$claim/approve")->assertNoContent();
        $this->assertDatabaseHas('player_claims', ['id' => $claim, 'status' => 'approved', 'decided_by' => $a->id]);
        $this->assertDatabaseHas('players', ['id' => $id, 'merged_into_id' => $c->profile()->id]);
        $this->getJson('/api/v1/players/'.$id.'/stats')->assertNotFound();
        $this->flushSession()
            ->actingAs($c)
            ->getJson('/api/v1/matches/'.$game['id'])
            ->assertOk()
            ->assertJsonPath('sides.0.members.0.playerId', $c->profile()->id);
    }

    public function test_training_cricket_projection_filters_and_export(): void
    {
        $this->freezeTime();
        $user = User::factory()->create();
        $game = $this->setupGame($user);
        $game['config'] = ['mode' => 'cricket', 'variant' => 'standard', 'format' => $game['config']['format']];
        $game['context'] = 'training';
        $game['startedAt'] = now()->subMinutes(6)->toISOString();
        $p = $game['sides'][0]['members'][0]['id'];
        $this->actingAs($user)->postJson('/api/v1/matches', $game)->assertOk();
        $url = '/api/v1/matches/'.$game['id'];
        $events = array_map(fn ($codes) => $this->event($p, ['darts' => explode(' ', $codes)]), ['T20 T19 T18', 'T17 T16 T15', 'DB SB']);
        $d = ['events' => $events, 'baseVersion' => 0, 'leaseEpoch' => 1, 'deviceId' => 'one'];
        $this->postJson($url.'/events', $d)->assertOk()->assertJsonPath('winner', 0);
        $this->artisan('dartstats:rebuild-stats', ['--match' => $game['id']])->assertSuccessful();
        $stats = '/api/v1/players/'.$user->profile()->id.'/stats';
        $this->getJson($stats.'?mode=cricket')
            ->assertOk()
            ->assertJsonPath('cricket.marksPerRound', 7.875)
            ->assertJsonPath('training.minutes', 6)
            ->assertJsonCount(1, 'training.days')
            ->assertJsonPath('training.days.0.sessions', 1)
            ->assertJsonPath('training.days.0.minutes', 6)
            ->assertJsonPath('records', ['average' => null, 'visit' => null, 'checkout' => null, 'leg' => ['matchId' => $game['id'], 'date' => $game['startedAt']]])
            ->assertJsonPath('matches.played', 0)
            ->assertJsonPath('x01.visits', 0);
        $this->getJson($stats.'?mode=x01')->assertJsonPath('cricket.marksPerRound', null);
        $this->assertCount(3, json_decode($this->get('/api/v1/me/export?format=json')->streamedContent(), true)['visits']);
        $this->assertSame(4, substr_count($this->get('/api/v1/me/export?format=csv')->streamedContent(), "\n"));
        $this->deleteJson($url)->assertNoContent();
        $this->assertDatabaseCount('match_darts', 0);
    }

    public function test_a_game_can_be_won_without_a_dart_and_rebuilt(): void
    {
        [$a, $b] = User::factory(2)->create();
        $game = ['config' => ['mode' => 'killer', 'lives' => 1, 'numbers' => [5, 6], 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]]] + $this->setupGame($a, $b);
        $url = '/api/v1/matches/'.$game['id'];
        $this->flushSession()->actingAs($a)->postJson('/api/v1/matches', $game)->assertOk();
        // The own double makes a killer, the second one costs the only life.
        $visit = $this->event($game['sides'][0]['members'][0]['id'], ['darts' => ['D5', 'D5']]);
        $this->postJson($url.'/events', ['events' => [$visit], 'baseVersion' => 0, 'leaseEpoch' => 1, 'deviceId' => 'one'])
            ->assertOk()
            ->assertJsonPath('status', 'finished');
        $this->artisan('dartstats:rebuild-stats')->assertSuccessful();
        $this->flushSession()->actingAs($b)->getJson('/api/v1/players/'.$b->profile()->id.'/stats')
            ->assertOk()
            ->assertJsonPath('matches.won', 1)
            ->assertJsonPath('legs.bestDarts', null)
            ->assertJsonPath('programs.0.best', null)
            ->assertJsonPath('programs.0.darts', 0);
    }

    public function test_days_follow_the_time_zone_of_the_device_and_the_start(): void
    {
        $user = User::factory()->create();
        $this->travelTo('2026-12-29 12:00:00');
        $this->actingAs($user);
        // Winter in Berlin: still Sunday the 27th in London, already Monday there.
        foreach (['2026-12-27T23:10:00.000000Z', '2026-12-27T22:50:00.000000Z'] as $i => $start) {
            $game = ['context' => 'training', 'startedAt' => $start] + $this->setupGame($user);
            $this->postJson('/api/v1/matches', $game)->assertOk();
            $visit = $this->event($game['sides'][0]['members'][0]['id'], ['darts' => ['T20', 'D20']]);
            $visit['createdAt'] = '2026-12-27T23:30:00.000000Z';
            if ($i) {
                $visit['payload'] = ['participant' => $visit['payload']['participant'], 'kind' => 'total', 'total' => 100, 'dartsUsed' => 2];
            }
            $this->postJson('/api/v1/matches/'.$game['id'].'/events', ['events' => [$visit], 'baseVersion' => 0, 'leaseEpoch' => 1, 'deviceId' => 'one'])
                ->assertOk()->assertJsonPath('status', 'finished');
        }
        $stats = '/api/v1/players/'.$user->profile()->id.'/stats';
        $this->getJson($stats.'?tz=Europe/Berlin')
            ->assertOk()
            ->assertJsonPath('trend.*.date', ['2026-12-27', '2026-12-28'])
            ->assertJsonPath('training.days.*.date', ['2026-12-27', '2026-12-28'])
            // Attempts that nobody entered are not 0.
            ->assertJsonPath('trend.*.checkoutAttempts', [null, 1])
            ->assertJsonPath('trend.*.checkoutHits', [null, 1])
            // Reached twice. What was started first counts.
            ->assertJsonPath('records.checkout.date', '2026-12-27T22:50:00.000000Z');
        $this->getJson($stats.'?tz=Mars/Olympus')->assertOk()->assertJsonPath('trend.*.date', ['2026-12-27']);
    }

    public function test_program_figures_cover_all_sessions_and_keep_the_latest_thirty(): void
    {
        $a = User::factory()->create();
        $this->flushSession()->actingAs($a);
        for ($i = 1; $i <= 32; $i++) {
            $game = [
                'config' => ['mode' => 'highscore', 'rounds' => 1, 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]],
                'context' => 'training',
            ] + $this->setupGame($a);
            $this->postJson('/api/v1/matches', $game)->assertOk();
            $visit = $this->event($game['sides'][0]['members'][0]['id'], ['total' => $i === 1 ? 100 : 20]);
            $this->postJson('/api/v1/matches/'.$game['id'].'/events', ['events' => [$visit], 'baseVersion' => 0, 'leaseEpoch' => 1, 'deviceId' => 'one'])->assertOk();
            $this->travel(1)->minutes();
        }
        $this->getJson('/api/v1/players/'.$a->profile()->id.'/stats')
            ->assertJsonCount(1, 'programs')
            ->assertJsonPath('programs.0.sessions', 32)
            ->assertJsonPath('programs.0.best', 100)
            ->assertJsonPath('programs.0.average', 22.5)
            ->assertJsonCount(30, 'programs.0.history');
    }

    public function test_offline_timestamps_amendment_and_expiry(): void
    {
        $user = User::factory()->create();
        $game = $this->setupGame($user);
        $game['startedAt'] = now()->subDays(3)->toISOString();
        $this->actingAs($user)->postJson('/api/v1/matches', $game)->assertOk();
        $url = '/api/v1/matches/'.$game['id'].'/events';
        $p = $game['sides'][0]['members'][0]['id'];
        $v = $this->event($p, ['total' => 100, 'dartsUsed' => 2]);
        $d = ['baseVersion' => 0, 'deviceId' => 'one', 'leaseEpoch' => 1];
        $v['createdAt'] = now()->subDays(2)->toISOString();
        $this->postJson($url, $d + ['events' => [$v]])->assertOk()->assertJsonPath('finishedAt', $v['createdAt']);
        $amend = [
            'id' => (string) Str::uuid(),
            'type' => 'amend',
            'payload' => ['target' => $v['id'], 'visit' => ['kind' => 'darts', 'participant' => $p, 'darts' => ['T20', 'D20']]],
            'createdAt' => now()->toISOString(),
        ];
        $d['baseVersion'] = 1;
        $this->postJson($url, $d + ['events' => [$amend]])->assertConflict()->assertJsonPath('code', 'match_closed');
        $user->role = 'admin';
        $user->save();
        $this->postJson($url, $d + ['events' => [$amend]])->assertOk();
        $this->assertDatabaseCount('match_darts', 2);
    }

    public function test_fast_device_clock_is_corrected_and_retries_stay_idempotent(): void
    {
        $this->freezeTime();
        $user = User::factory()->create();
        $game = ['startedAt' => now()->addHour()->toISOString()] + $this->setupGame($user);
        $this->actingAs($user)->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('startedAt', now()->toISOString());
        $this->postJson('/api/v1/matches', $game)->assertOk();
        $event = ['createdAt' => now()->addHour()->toISOString()] + $this->event($game['sides'][0]['members'][0]['id'], ['total' => 60]);
        $body = ['baseVersion' => 0, 'deviceId' => 'one', 'leaseEpoch' => 1, 'events' => [$event]];
        foreach ([1, 2] as $_) {
            $this->postJson('/api/v1/matches/'.$game['id'].'/events', $body)->assertOk()->assertJsonPath('version', 1);
        }
        $this->getJson('/api/v1/matches/'.$game['id'])->assertJsonPath('events.0.createdAt', now()->toISOString());
    }

    public function test_offline_match_follows_a_guest_merged_in_the_meantime(): void
    {
        [$owner, $friend] = User::factory(2)->create();
        $guest = (string) Str::uuid();
        $this->actingAs($owner)->postJson('/api/v1/players', ['id' => $guest, 'name' => 'Guest'])->assertOk();
        DB::table('players')->where('id', $guest)->update(['merged_into_id' => $friend->profile()->id]);
        $game = $this->setupGame($owner, $friend);
        $game['sides'][1]['members'][0]['playerId'] = $guest;
        $this->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('sides.1.members.0.playerId', $friend->profile()->id);
        // Guest and account in one match: nobody counts twice, and what was played is not lost.
        $both = $this->setupGame($owner, $friend, $friend);
        $both['sides'][1]['members'][0]['playerId'] = $guest;
        $this->postJson('/api/v1/matches', $both)->assertOk()
            ->assertJsonPath('sides.1.members.0.playerId', $guest)->assertJsonPath('sides.1.members.0.consent', 'declined')
            ->assertJsonPath('sides.2.members.0.playerId', $friend->profile()->id)->assertJsonPath('sides.2.members.0.consent', 'accepted');
        // The same with two guests, of whom the first one counts.
        $second = (string) Str::uuid();
        DB::table('players')->insert(['id' => $second, 'name' => 'Second', 'merged_into_id' => $guest]);
        $guests = $this->setupGame($friend, $friend);
        $guests['sides'][0]['members'][0]['playerId'] = $second;
        $guests['sides'][1]['members'][0]['playerId'] = $guest;
        $this->postJson('/api/v1/matches', $guests)->assertOk()->assertJsonPath('sides.0.members.0.playerId', $friend->profile()->id)->assertJsonPath('sides.1.members.0.consent', 'declined');
        $this->postJson('/api/v1/matches', $guests)->assertOk();
        $this->postJson('/api/v1/matches/'.$guests['id'].'/events', ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => [
            $this->event($guests['sides'][0]['members'][0]['id'], ['total' => 60]),
            $this->event($guests['sides'][1]['members'][0]['id'], ['total' => 100, 'dartsUsed' => 2]),
        ]])->assertOk()->assertJsonPath('status', 'finished');
        $this->getJson('/api/v1/players/'.$friend->profile()->id.'/stats')->assertJsonPath('matches.played', 1)->assertJsonPath('x01.visits', 1)->assertJsonPath('opponents', []);
    }

    public function test_a_remote_match_has_one_rematch(): void
    {
        [$a, $b, $c] = User::factory(3)->create();
        $signIn = fn (User $u) => $this->flushSession()->actingAs($u);
        $game = ['remote' => true] + $this->setupGame($a, $b);
        $url = '/api/v1/matches/'.$game['id'];
        $signIn($a)->postJson('/api/v1/matches', $game)->assertOk()->assertJsonPath('rematch', null);
        $won = $this->event($game['sides'][0]['members'][0]['id'], ['total' => 100, 'dartsUsed' => 2]);
        $this->postJson($url.'/events', ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => [$won]])->assertOk()->assertJsonPath('revision', 2);

        $again = fn (User ...$players) => ['remote' => true, 'rematchOf' => $game['id']] + $this->setupGame(...$players);
        // Somebody else's match is none of this one's business, and neither is one that did not take part in.
        $signIn($c)->postJson('/api/v1/matches', $again($b, $a))->assertOk();
        $signIn($a)->postJson('/api/v1/matches', $again($a, $c))->assertOk();
        $this->getJson($url)->assertJsonPath('rematch', null)->assertJsonPath('revision', 2);

        $first = $again($b, $a);
        $this->postJson('/api/v1/matches', $first)->assertOk();
        $this->getJson($url.'/changes?version=1&revision=2')->assertOk()->assertJsonPath('meta.rematch', $first['id']);
        $second = $again($b, $a);
        $signIn($b)->postJson('/api/v1/matches', $second)->assertConflict()->assertJsonPath('code', 'rematch_begun')->assertJsonPath('rematch', $first['id']);
        $this->assertDatabaseMissing('matches', ['id' => $second['id']]);
        // Who may see the match before, but not this one, is not told which one it is.
        DB::table('match_scorekeepers')->insert(['match_id' => $game['id'], 'user_id' => $c->id]);
        $signIn($c)->getJson($url)->assertOk()->assertJsonPath('rematch', null);
        $this->postJson('/api/v1/matches', $again($b, $a))->assertConflict()->assertJsonPath('code', 'rematch_begun')->assertJsonMissingPath('rematch');
        // A lost answer, and the same match without what it belongs to.
        $signIn($a)->postJson('/api/v1/matches', $first)->assertOk();
        $this->postJson('/api/v1/matches', Arr::except($first, 'rematchOf'))->assertOk();

        $this->postJson("/api/v1/matches/$first[id]/abort", ['deviceId' => 'one', 'leaseEpoch' => 1])->assertOk();
        $this->getJson($url)->assertJsonPath('rematch', null)->assertJsonPath('revision', 4);
        $signIn($b)->postJson('/api/v1/matches', $second)->assertOk();
        $this->getJson($url)->assertJsonPath('rematch', $second['id']);
        $this->deleteJson('/api/v1/matches/'.$second['id'])->assertNoContent();
        $this->getJson($url)->assertJsonPath('rematch', null)->assertJsonPath('revision', 6);
        $this->deleteJson($url)->assertForbidden();
        $signIn($a)->deleteJson($url)->assertNoContent();
        $this->postJson('/api/v1/matches', $again($b, $a))->assertOk();
    }

    public function test_streaks_use_finish_order_and_only_opposing_sides(): void
    {
        [$a,$b,$c] = User::factory(3)->create();
        $this->actingAs($a);
        foreach ([2 => true, 1 => true, 3 => false] as $day => $won) {
            $game = $this->setupGame($a, $b);
            $game['startedAt'] = now()->subDays($day)->subMinutes(5)->toISOString();
            $this->postJson('/api/v1/matches', $game)->assertOk();
            [$first,$second] = array_column(array_column(array_column($game['sides'], 'members'), 0), 'id');
            $events = $won ? [] : [$this->event($first, ['total' => 50])];
            $events[] = $this->event($won ? $first : $second, ['total' => 100, 'dartsUsed' => 2]);
            foreach (array_keys($events) as $index) {
                $events[$index]['createdAt'] = now()->subDays($day)->toISOString();
            }
            $this->postJson('/api/v1/matches/'.$game['id'].'/events', [
                'deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events,
            ])->assertOk();
        }
        $url = '/api/v1/players/'.$a->profile()->id.'/stats';
        $this->getJson($url.'?opponent='.$b->profile()->id)
            ->assertJsonPath('matches.currentStreak', 2)
            ->assertJsonPath('matches.bestStreak', 2)
            ->assertJsonPath('opponents.0', ['playerId' => $b->profile()->id, 'name' => $b->profile()->name, 'played' => 3, 'won' => 2, 'lost' => 1, 'legsWon' => 2, 'legsLost' => 1])
            ->assertJsonPath('matches.winRate', 2 / 3);
        $this->getJson($url.'?opponent='.$c->profile()->id)->assertJsonPath('matches.played', 0);
        $this->getJson($url.'?from='.now()->subHours(40)->toISOString())->assertJsonPath('matches.played', 1);
        $this->getJson($url.'?to='.now()->subDays(5)->toDateString())->assertJsonPath('matches.played', 0);
    }

    public function test_archived_player_and_abort(): void
    {
        $user = User::factory()->create();
        $game = $this->setupGame($user);
        $id = (string) Str::uuid();
        $this->actingAs($user)->postJson('/api/v1/players', ['id' => $id, 'name' => 'Guest'])->assertOk();
        $this->patchJson('/api/v1/players/'.$id, ['archived' => true])->assertOk()->assertJsonPath('archived', true);
        $game['sides'][0]['members'][0]['playerId'] = $id;
        $this->postJson('/api/v1/matches', $game)->assertOk();
        $url = '/api/v1/matches/'.$game['id'];
        $lease = ['deviceId' => 'one', 'leaseEpoch' => 1];
        $this->postJson($url.'/abort', $lease)->assertJsonPath('status', 'aborted');
        $v = $this->event($game['sides'][0]['members'][0]['id'], ['total' => 60]);
        $this->postJson($url.'/events', $lease + ['baseVersion' => 0, 'events' => [$v]])->assertConflict()->assertJsonPath('code', 'match_closed');
        $this->assertDatabaseCount('match_events', 0);
    }

    /** The app calculates the figures of a single match on its own (frontend/src/engine/stats.ts). */
    public function test_statistics_of_one_match_equal_those_of_the_app(): void
    {
        $user = User::factory()->create();
        $file = json_decode(file_get_contents(base_path('../shared/conformance/generated.json')), true, 512, JSON_THROW_ON_ERROR);
        $compared = 0;
        foreach (array_filter($file['matches'], fn ($m) => isset($m['stats'])) as $m) {
            $id = (string) Str::uuid();
            DB::table('matches')->insert([
                'id' => $id, 'config' => json_encode($m['config']), 'mode' => $m['config']['mode'], 'context' => 'match', 'status' => 'finished',
                'side_count' => count($m['sides']), 'side_names' => '[]', 'summary' => '[]', 'created_by' => $user->id,
                'started_at' => now(), 'finished_at' => now(),
                'fingerprint' => '', 'version' => 0, 'revision' => 0, 'lease_epoch' => 1, 'controller_device_id' => 'one',
            ]);
            $ids = $players = [];
            foreach ($m['sides'] as $side => $members) {
                foreach ($members['members'] as $position => $p) {
                    DB::table('players')->insert(['id' => $players[$p] = (string) Str::uuid(), 'name' => $p]);
                    DB::table('match_participants')->insert(['id' => $ids[$p] = (string) Str::uuid(), 'match_id' => $id, 'player_id' => $players[$p], 'side' => $side, 'position' => $position, 'consent' => 'accepted']);
                }
            }
            $m = json_decode(strtr(json_encode($m), array_combine(array_map(fn ($p) => "\"$p\"", array_keys($ids)), array_map(fn ($i) => "\"$i\"", $ids))), true);
            foreach ($m['events'] as $i => $event) {
                $m['events'][$i]['id'] = $uuids[$event['id']] ??= (string) Str::uuid();
                if ($event['type'] === 'amend') {
                    $m['events'][$i]['payload']['target'] = $uuids[$event['payload']['target']];
                }
            }
            Projection::replace(DB::table('matches')->find($id), MatchEngine::replay($m['config'], $m['sides'], $m['events']));
            foreach ($ids as $p => $participant) {
                $server = json_decode(json_encode((new PlayerStats)->get($players[$p])), true);
                $program = $m['stats'][$participant]['program'];
                unset($m['stats'][$participant]['program']);
                $this->assertCount($program ? 1 : 0, $server['programs']);
                if ($program) {
                    $this->assertSame($program, ['result' => $server['programs'][0]['best'], 'hits' => $server['programs'][0]['hits'], 'darts' => $server['programs'][0]['darts']], $m['name']);
                    $compared++;
                }
                foreach ($m['stats'][$participant] as $group => $expected) {
                    $actual = is_array($expected) ? array_intersect_key($server[$group], $expected) : $server[$group];
                    $this->assertEqualsWithDelta($expected, $actual, 1e-9, "{$m['name']} $p $group");
                    $compared++;
                }
            }
        }
        $this->assertGreaterThan(500, $compared);
    }

    public function test_single_darts_become_the_default_for_existing_accounts(): void
    {
        $user = User::factory()->create(['settings' => ['inputMode' => 'quick', 'theme' => 'light'] + User::DEFAULTS]);
        (require database_path('migrations/2026_12_31_000000_default_to_single_darts.php'))->up();
        $this->assertEquals(['theme' => 'light'] + User::DEFAULTS, $user->fresh()->settings);
        $this->assertSame('detailed', User::DEFAULTS['inputMode']);
    }

    public function test_only_double_out_tells_which_double_was_aimed_at(): void
    {
        [$user, $waiting] = User::factory(2)->create();
        $this->actingAs($user);
        foreach (['double', 'straight'] as $out) {
            $game = $this->setupGame($user, $waiting);
            $game['config']['out'] = $out;
            $this->postJson('/api/v1/matches', $game)->assertOk();
            $visit = $this->event($game['sides'][0]['members'][0]['id'], ['darts' => ['T20', 'M', 'D20']]);
            $this->postJson('/api/v1/matches/'.$game['id'].'/events', ['events' => [$visit], 'baseVersion' => 0, 'leaseEpoch' => 1, 'deviceId' => 'one'])->assertOk();
        }
        $url = '/api/v1/players/'.$user->profile()->id.'/stats';
        $this->getJson($url)->assertJsonPath('checkout.doubles.0.attempts', 2);
        // Both legs were over before the other one could throw.
        $this->getJson('/api/v1/players/'.$waiting->profile()->id.'/stats')
            ->assertJsonPath('trend.0.matches', 2)
            ->assertJsonPath('trend.0.average', null)
            ->assertJsonPath('trend.0.checkoutAttempts', null);
        // As an earlier version stored it.
        DB::table('match_darts')->where('attempt', true)->update(['double_segment' => 20]);
        $this->getJson($url)->assertJsonPath('checkout.doubles.0.attempts', 4);
        (require database_path('migrations/2027_01_03_000000_drop_guessed_doubles.php'))->up();
        $this->getJson($url)->assertJsonPath('checkout.doubles.0.attempts', 2);
    }

    public function test_places_are_played_out_or_ended_and_only_the_first_has_won(): void
    {
        [$a, $b, $c] = User::factory(3)->create();
        $game = $this->setupGame($a, $b, $c);
        $game['config']['start'] = 40;
        $game['config']['format']['places'] = true;
        $url = '/api/v1/matches/'.$game['id'];
        [$p, $q, $r] = array_map(fn ($s) => $s['members'][0]['id'], $game['sides']);
        $this->actingAs($a)->postJson('/api/v1/matches', $game)->assertOk();
        $other = fn (string $type) => ['id' => (string) Str::uuid(), 'type' => $type, 'payload' => (object) [], 'createdAt' => now()->toISOString()];
        $send = fn (int $version, array ...$events) => $this->postJson($url.'/events', ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => $version, 'events' => $events]);
        $send(0, $other('stop'))->assertUnprocessable();
        $send(0, $this->event($p, ['darts' => ['D20']]))->assertOk()->assertJsonPath('status', 'live')->assertJsonPath('winner', null);
        $this->getJson('/api/v1/matches')->assertJsonPath('data.0.sides.0.place', 1)->assertJsonPath('data.0.sides.1.place', null);
        $send(1, $other('stop'))->assertOk()->assertJsonPath('status', 'finished')->assertJsonPath('winner', 0);
        $this->assertStringContainsString('"type":"stop","payload":{}', $this->getJson($url)->getContent());
        $this->assertDatabaseCount('match_results', 3);
        $send(2, $other('stop'))->assertConflict()->assertJsonPath('code', 'match_closed');

        $send(2, $other('undo'), $this->event($q, ['darts' => ['S20', 'M', 'M']]), $this->event($r, ['darts' => ['M', 'D20']]))
            ->assertOk()->assertJsonPath('status', 'finished')->assertJsonPath('winner', 0);
        $sides = $this->getJson('/api/v1/matches')->json('data.0.sides');
        $this->assertSame([1, 3, 2], array_column($sides, 'place'));
        $this->assertSame([1, 0, 0], DB::table('match_results')->orderBy('id')->pluck('won')->map(fn ($v) => (int) $v)->all());
        // The second checkout counts as one, but not as a leg that was won.
        $third = $this->getJson('/api/v1/players/'.$c->profile()->id.'/stats')->json();
        $this->assertSame(1, $third['checkout']['count']);
        $this->assertSame(['won' => 0, 'lost' => 1], array_intersect_key($third['legs'], ['won' => 0, 'lost' => 0]));
        $this->assertNull($third['legs']['bestDarts']);
        // Somebody else won, so neither has beaten the other.
        $record = array_column($third['opponents'], null, 'playerId');
        $this->assertSame([1, 0, 1], [$record[$a->profile()->id]['played'], $record[$a->profile()->id]['won'], $record[$a->profile()->id]['lost']]);
        $this->assertSame([1, 0, 0], [$record[$b->profile()->id]['played'], $record[$b->profile()->id]['won'], $record[$b->profile()->id]['lost']]);
        $this->assertSame(1, $this->getJson('/api/v1/players/'.$a->profile()->id.'/stats')->json('legs.bestDarts'));
    }

    public function test_private_and_declined_opponents_in_the_head_to_head(): void
    {
        [$a, $b, $c] = User::factory(3)->create();
        $this->actingAs($a);
        $play = function (bool $won) use ($a, $b): string {
            $game = $this->setupGame($a, $b);
            $this->postJson('/api/v1/matches', $game)->assertOk();
            [$p, $q] = array_map(fn ($s) => $s['members'][0]['id'], $game['sides']);
            $events = $won ? [] : [$this->event($p, ['total' => 26])];
            $events[] = $this->event($won ? $p : $q, ['total' => 100, 'dartsUsed' => 2]);
            $this->postJson('/api/v1/matches/'.$game['id'].'/events', ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events])->assertOk();

            return $game['id'];
        };
        $play(false);
        $declined = $play(true);
        $stats = '/api/v1/players/'.$a->profile()->id.'/stats';
        $rival = '?opponent='.$b->profile()->id;
        $this->flushSession()->actingAs($b)->putJson('/api/v1/matches/'.$declined.'/participation', ['consent' => 'declined'])->assertNoContent();
        $this->patchJson('/api/v1/me', ['settings' => ['statsVisibility' => 'private']])->assertOk();
        $this->getJson($stats)->assertJsonPath('opponents.0.lost', 1);

        $this->flushSession()->actingAs($c)->getJson($stats.$rival)->assertJsonPath('opponents.0.played', 1)
            ->assertJsonPath('opponents.0.lost', null)->assertJsonPath('opponents.0.legsLost', null);
        $this->flushSession()->actingAs($a)->getJson($stats)->assertJsonPath('opponents.0.lost', 1);
        $this->getJson('/api/v1/matches'.$rival)->assertJsonCount(2, 'data');
        $this->getJson('/api/v1/matches'.$rival.'&counted=1')->assertJsonCount(1, 'data');
    }

    public function test_rankings_agree_with_the_statistics_and_leave_out_who_wants_it(): void
    {
        [$a, $b, $c] = User::factory(3)->create();
        $this->actingAs($a)->getJson('/api/v1/rankings')->assertOk()->assertExactJson([]);
        $play = function (array $players, array $rounds, array $change = []): string {
            $game = array_replace_recursive($this->setupGame(...$players), $change);
            $this->postJson('/api/v1/matches', $game)->assertOk();
            $events = array_map(fn ($r) => $this->event($game['sides'][$r[0]]['members'][0]['id'], $r[1]), $rounds);
            $this->postJson('/api/v1/matches/'.$game['id'].'/events', ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events])
                ->assertOk()->assertJsonPath('status', 'finished');

            return $game['id'];
        };
        $x01 = ['config' => ['start' => 301]];
        $play([$a, $b], [[0, ['total' => 180]], [1, ['total' => 60]], [0, ['total' => 81]], [1, ['total' => 41]], [0, ['total' => 40, 'dartsUsed' => 1, 'doubleAttempts' => 1]]], $x01);
        $declined = $play([$c, $b], [[0, ['total' => 20]], [1, ['total' => 20]], [0, ['total' => 80, 'dartsUsed' => 2, 'doubleAttempts' => 1]]]);
        $play([$b], [[0, ['total' => 60]], [0, ['total' => 40, 'dartsUsed' => 2, 'doubleAttempts' => 2]]], ['context' => 'training']);

        $of = fn (User $u, string $query = '') => collect($this->getJson('/api/v1/rankings'.$query)->assertOk()->json())->firstWhere('playerId', $u->profile()->id);
        foreach (['', '?context=match', '?context=training', '?from=2000-01-01'] as $query) {
            foreach ([$a, $b, $c] as $u) {
                $stats = $this->getJson('/api/v1/players/'.$u->profile()->id.'/stats'.$query)->assertOk()->json();
                $entry = $of($u, $query);
                if ($entry === null) {
                    $this->assertSame([0, 0, 0], [$stats['x01']['visits'], $stats['cricket']['visits'], $stats['matches']['played']]);

                    continue;
                }
                unset($entry['x01']['first9Darts']);
                foreach (['x01', 'checkout', 'cricket', 'matches'] as $part) {
                    $this->assertEquals(array_intersect_key($stats[$part], $entry[$part]), $entry[$part], "$query $part");
                }
            }
        }
        $this->assertSame(1, $of($a)['x01']['count180']);
        $this->assertNull($of($a, '?to=2000-01-01'));
        $this->getJson('/api/v1/rankings?opponent='.$b->profile()->id)->assertUnprocessable();

        $this->flushSession()->actingAs($b)->putJson('/api/v1/matches/'.$declined.'/participation', ['consent' => 'declined'])->assertNoContent();
        $this->assertSame(1, $of($b)['matches']['played']);
        $this->patchJson('/api/v1/me', ['settings' => ['statsVisibility' => 'private']])->assertOk();
        $this->assertNotNull($of($b));
        $this->flushSession()->actingAs($a);
        $this->assertNull($of($b));
        $this->assertNotNull($of($c));
        $this->app['auth']->forgetGuards();
        $this->flushSession()->getJson('/api/v1/rankings')->assertUnauthorized();
    }

    public function test_a_match_taken_back_and_played_on_ends_anew(): void
    {
        $user = User::factory()->create();
        $game = $this->setupGame($user);
        $game['startedAt'] = now()->subHours(5)->toISOString();
        $this->actingAs($user)->postJson('/api/v1/matches', $game)->assertOk();
        $p = $game['sides'][0]['members'][0]['id'];
        $send = fn (int $version, array ...$events) => $this->postJson('/api/v1/matches/'.$game['id'].'/events', ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => $version, 'events' => $events]);
        $undo = fn () => ['id' => (string) Str::uuid(), 'type' => 'undo', 'payload' => (object) [], 'createdAt' => now()->toISOString()];
        $first = ['createdAt' => now()->subHours(4)->toISOString()] + $this->event($p, ['total' => 100, 'dartsUsed' => 2]);
        $send(0, $first)->assertOk()->assertJsonPath('finishedAt', $first['createdAt']);
        $second = ['createdAt' => now()->subHour()->toISOString()] + $this->event($p, ['total' => 100, 'dartsUsed' => 3]);
        // Whoever went home had seen the other end. A correction alone changes nothing about that.
        DB::table('matches')->update(['closed' => true]);
        $send(1, $undo(), $second)->assertOk()->assertJsonPath('finishedAt', $second['createdAt'])->assertJsonPath('closed', false);
        DB::table('matches')->update(['closed' => true]);
        $amend = fn (int $darts) => ['id' => (string) Str::uuid(), 'type' => 'amend', 'payload' => ['target' => $second['id'], 'visit' => ['participant' => $p, 'kind' => 'total', 'total' => $darts ? 100 : 0, 'dartsUsed' => $darts ?: null]], 'createdAt' => now()->toISOString()];
        $send(3, $amend(2))->assertOk()->assertJsonPath('finishedAt', $second['createdAt'])->assertJsonPath('closed', true);
        $third = $this->event($p, ['total' => 100, 'dartsUsed' => 2]);
        $third['createdAt'] = now()->subMinutes(5)->toISOString();
        $send(4, $amend(0), $third)->assertOk()->assertJsonPath('finishedAt', $third['createdAt']);
        $send(6, $undo())->assertOk()->assertJsonPath('status', 'live')->assertJsonPath('finishedAt', null);
        $this->assertDatabaseCount('match_results', 0);
        $this->assertDatabaseCount('match_visits', 0);
    }
}

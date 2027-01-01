<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;

final class EquipmentTest extends TestCase
{
    use RefreshDatabase;

    private const DARTS = ['name' => 'Steel', 'barrel' => 'Wolfram 90 %', 'shaft' => null, 'flight' => 'Standard', 'weight' => 22.5];

    /** One leg of 101, won with these visits. */
    private function play(User $u, string $at, int ...$totals): void
    {
        $id = (string) Str::uuid();
        $member = (string) Str::uuid();
        $this->postJson('/api/v1/matches', [
            'id' => $id,
            'context' => 'training',
            'config' => ['mode' => 'x01', 'start' => 101, 'in' => 'straight', 'out' => 'double', 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]],
            'sides' => [['name' => null, 'members' => [['id' => $member, 'playerId' => $u->profile()->id]]]],
            'startedAt' => $at,
            'deviceId' => 'one',
        ])->assertOk();
        $events = array_map(fn ($total) => [
            'id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => $at,
            'payload' => ['participant' => $member, 'kind' => 'total', 'total' => $total] + ($total === 40 ? ['dartsUsed' => 1, 'doubleAttempts' => 1] : []),
        ], $totals);
        $this->postJson("/api/v1/matches/$id/events", ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events])->assertOk()->assertJsonPath('status', 'finished');
    }

    public function test_matches_belong_to_the_darts_in_use_when_they_began(): void
    {
        [$a, $b] = User::factory(2)->create();
        $this->actingAs($a);
        [$old, $new] = [(string) Str::uuid(), (string) Str::uuid()];
        $this->play($a, '2026-01-01T10:00:00Z', 61, 40);
        $this->play($a, '2026-02-01T10:00:00Z', 21, 20, 20, 40);
        $this->play($a, '2026-03-01T10:00:00Z', 30, 31, 40);

        $this->getJson('/api/v1/equipment')->assertOk()->assertExactJson([]);
        $this->putJson("/api/v1/equipment/$old", self::DARTS)->assertOk()->assertJsonPath('0.active', false)->assertJsonPath('0.figures.matches', 0);
        $this->putJson("/api/v1/equipment/$old", ['name' => 'Alt', 'shaft' => 'Kurz'] + self::DARTS)->assertOk();
        $this->putJson("/api/v1/equipment/$new", ['name' => 'Neu', 'weight' => 24] + self::DARTS)->assertOk();
        $this->putJson('/api/v1/equipment/active', ['id' => $old, 'from' => '2026-01-15T00:00:00Z', 'active' => true])->assertOk();
        // The darts of today were there before the app knew of them.
        $list = $this->putJson('/api/v1/equipment/active', ['id' => $new, 'from' => '2026-02-15T00:00:00Z', 'active' => true])->assertOk()->json();
        $this->assertSame(['Alt', 'Kurz', 22.5, false], [$list[0]['name'], $list[0]['shaft'], $list[0]['weight'], $list[0]['active']]);
        $this->assertSame([['from' => '2026-01-15T00:00:00.000000Z', 'to' => '2026-02-15T00:00:00.000000Z']], $list[0]['uses']);
        $this->assertSame([['from' => '2026-02-15T00:00:00.000000Z', 'to' => null]], $list[1]['uses']);
        $this->assertSame([1, 1, 1, 1], [$list[0]['figures']['matches'], $list[1]['figures']['matches'], $list[1]['figures']['checkoutHits'], $list[1]['figures']['checkoutAttempts']]);
        $this->assertLessThan($list[1]['figures']['average'], $list[0]['figures']['average']);

        $stats = '/api/v1/players/'.$a->profile()->id.'/stats';
        $this->getJson("$stats?equipment=$new")->assertOk()->assertJsonPath('training.sessions', 1)->assertJsonPath('x01.visits', 3);
        $this->getJson($stats)->assertJsonPath('training.sessions', 3);

        // Since when can be corrected in both directions. The others were in use until then.
        $this->putJson('/api/v1/equipment/active', ['id' => $new, 'from' => '2026-03-02T00:00:00Z', 'active' => true])
            ->assertJsonCount(1, '1.uses')
            ->assertJsonPath('1.figures.matches', 0)
            ->assertJsonPath('0.uses.0.to', '2026-03-02T00:00:00.000000Z')
            ->assertJsonPath('0.figures.matches', 2);
        $this->putJson('/api/v1/equipment/active', ['id' => $new, 'from' => '2026-02-15T00:00:00Z', 'active' => true])->assertJsonPath('0.figures.matches', 1)->assertJsonPath('1.figures.matches', 1);
        // An earlier date takes back what came after it.
        $list = $this->putJson('/api/v1/equipment/active', ['id' => $old, 'from' => '2025-12-01T00:00:00Z', 'active' => true])->json();
        $this->assertSame([3, 0, true, []], [$list[0]['figures']['matches'], $list[1]['figures']['matches'], $list[0]['active'], $list[1]['uses']]);
        $this->getJson("$stats?equipment=$new")->assertJsonPath('training.sessions', 0);
        $this->putJson('/api/v1/equipment/active', ['id' => $old, 'from' => '2026-02-15T00:00:00Z', 'active' => false])->assertJsonPath('0.active', false)->assertJsonPath('0.figures.matches', 2);
        // Put away on a device that does not know yet that others are in use.
        $this->putJson('/api/v1/equipment/active', ['id' => $new, 'from' => '2026-02-20T00:00:00Z', 'active' => true])->assertJsonPath('1.active', true);
        $this->putJson('/api/v1/equipment/active', ['id' => $old, 'from' => '2026-04-01T00:00:00Z', 'active' => false])->assertJsonPath('1.active', true)->assertJsonPath('0.figures.matches', 2);

        $this->assertStringContainsString('"equipment":[{"id":"'.$old.'"', $this->get('/api/v1/me/export?format=json')->streamedContent());

        // For an opponent the own darts only choose among the matches against oneself.
        $other = '/api/v1/players/'.$b->profile()->id.'/stats';
        $this->getJson("$other?equipment=$old&opponent=".$a->profile()->id)->assertOk()->assertJsonPath('matches.played', 0);
        $this->getJson("$other?equipment=$old")->assertNotFound();
        $this->getJson("/api/v1/matches?equipment=$old")->assertOk()->assertJsonCount(2, 'data');
        // Written down for somebody else in the meantime: not played with them.
        DB::table('match_participants')->where('match_id', DB::table('matches')->orderBy('started_at')->value('id'))->update(['player_id' => $b->profile()->id]);
        $this->getJson("/api/v1/matches?equipment=$old")->assertJsonCount(1, 'data');

        // The number of the account alone shows nothing, it may have been given anew after a backup was restored.
        DB::table('equipment')->where('id', $new)->update(['player_id' => (string) Str::uuid()]);
        $this->getJson('/api/v1/equipment')->assertJsonCount(1);
        DB::table('equipment')->where('id', $new)->update(['player_id' => $a->profile()->id]);

        // Nobody else sees or changes any of it.
        $this->flushSession()->actingAs($b)->getJson('/api/v1/equipment')->assertExactJson([]);
        $this->getJson("$stats?equipment=$old")->assertNotFound();
        $this->getJson('/api/v1/players/'.$b->profile()->id."/stats?equipment=$old")->assertNotFound();
        $this->getJson("/api/v1/rankings?equipment=$old")->assertUnprocessable();
        $this->putJson("/api/v1/equipment/$old", self::DARTS)->assertConflict();
        $this->putJson('/api/v1/equipment/active', ['id' => $old, 'from' => '2026-01-01T00:00:00Z', 'active' => true])->assertNotFound();
        $this->deleteJson("/api/v1/equipment/$old")->assertNotFound();

        $this->flushSession()->actingAs($a)->deleteJson("/api/v1/equipment/$old")->assertOk()->assertJsonCount(1);
        $this->assertSame(3, DB::table('matches')->count());
    }

    public function test_a_foreign_table_is_left_alone(): void
    {
        $migration = require database_path('migrations/2027_01_06_000000_add_equipment.php');
        // Interrupted or left over from before a rollback: it goes on with the same table.
        $migration->up();
        Schema::drop('equipment');
        Schema::create('equipment', fn ($t) => $t->uuid('id'));
        try {
            $migration->up();
            $this->fail();
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('foreign table', $e->getMessage());
            $this->assertSame(['id'], Schema::getColumnListing('equipment'));
        } finally {
            Schema::drop('equipment');
            $migration->up();
        }
    }

    public function test_only_sensible_darts_are_accepted(): void
    {
        $this->actingAs(User::factory()->create());
        $url = '/api/v1/equipment/'.Str::uuid();
        foreach ([['name' => null], ['weight' => 0.5], ['weight' => 22.55], ['weight' => '22'], ['barrel' => str_repeat('x', 101)], ['other' => 1]] as $change) {
            $this->putJson($url, $change + self::DARTS)->assertUnprocessable();
        }
        $this->putJson($url, ['weight' => null] + self::DARTS)->assertOk()->assertJsonPath('0.weight', null);
        $this->putJson('/api/v1/equipment/active', ['id' => (string) Str::uuid(), 'from' => 'yesterday', 'active' => true])->assertUnprocessable();
    }
}

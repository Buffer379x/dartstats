<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

final class AchievementTest extends TestCase
{
    use RefreshDatabase;

    /**
     * One leg of X01. The visits alternate, the last one wins.
     *
     * @param  list<User>  $users
     */
    private function play(array $users, int $start, string $at, int ...$totals): string
    {
        $id = (string) Str::uuid();
        $members = array_map(fn () => (string) Str::uuid(), $users);
        $this->postJson('/api/v1/matches', [
            'id' => $id,
            'context' => count($users) > 1 ? 'match' : 'training',
            'config' => ['mode' => 'x01', 'start' => $start, 'in' => 'straight', 'out' => 'double', 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]],
            'sides' => array_map(fn ($u, $member) => ['name' => null, 'members' => [['id' => $member, 'playerId' => $u->profile()->id]]], $users, $members),
            'startedAt' => $at,
            'deviceId' => 'one',
        ])->assertOk();
        $last = count($totals) - 1;
        $events = array_map(fn ($total, $i) => [
            'id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => $at,
            'payload' => ['participant' => $members[$i % count($members)], 'kind' => 'total', 'total' => $total] + ($i === $last ? ['dartsUsed' => 3, 'doubleAttempts' => 1] : []),
        ], $totals, array_keys($totals));
        $this->postJson("/api/v1/matches/$id/events", ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events])->assertOk()->assertJsonPath('status', 'finished');

        return $id;
    }

    /** @return array<string, array{value: int|float|null, reached: array<int, string|null>}> */
    private function achievements(User $u): array
    {
        $list = $this->getJson('/api/v1/players/'.$u->profile()->id.'/achievements')->assertOk()->json();

        return array_map(fn ($a) => [
            'value' => $a['value'],
            'reached' => array_map(fn ($r) => $r['matchId'], array_filter(array_column($a['tiers'], 'reached', 'goal'))),
        ], array_column($list, null, 'kind'));
    }

    public function test_they_follow_from_the_matches(): void
    {
        [$a, $b] = User::factory(2)->create();
        $this->actingAs($a);
        $none = ['value' => null, 'reached' => []];
        $this->assertSame([$none], array_values(array_unique($this->achievements($a), SORT_REGULAR)));

        $first = $this->play([$a, $b], 501, '2026-01-01T10:00:00Z', 180, 60, 180, 60, 141);
        $training = $this->play([$a], 101, '2026-01-02T10:00:00Z', 61, 40);
        $second = $this->play([$a, $b], 501, '2026-01-03T10:00:00Z', 100, 60, 100, 60, 100, 60, 100, 60, 101);

        $now = $this->achievements($a);
        $this->assertSame(['value' => 2, 'reached' => [1 => $first]], $now['wins']);
        $this->assertSame(['value' => 2, 'reached' => []], $now['streak']);
        $this->assertSame(['value' => 2, 'reached' => [1 => $first]], $now['count180']);
        $this->assertSame(['value' => 141, 'reached' => [40 => $first, 80 => $first, 100 => $first, 130 => $first]], $now['checkout']);
        // A leg of 101 is no leg of 501.
        $this->assertSame(['value' => 9, 'reached' => [30 => $first, 24 => $first, 18 => $first, 15 => $first, 9 => $first]], $now['leg']);
        $this->assertEquals(['value' => 167, 'reached' => [40 => $first, 50 => $first, 60 => $first, 75 => $first, 90 => $first]], $now['average']);
        $this->assertSame([2, 1, $none], [$now['matches']['value'], $now['sessions']['value'], $now['titles']]);
        // The loser threw two visits only, later four.
        $other = $this->achievements($b);
        $this->assertSame([$none, 2], [$other['wins'], $other['matches']['value']]);
        $this->assertEquals(['value' => 60, 'reached' => [40 => null, 50 => null, 60 => null]], $other['average']);

        // Without the match nothing is left of what was reached in it.
        $this->deleteJson("/api/v1/matches/$first")->assertNoContent();
        $now = $this->achievements($a);
        $this->assertSame([$none, ['value' => 1, 'reached' => [1 => $second]]], [$now['count180'], $now['wins']]);
        $this->assertSame(['value' => 101, 'reached' => [40 => $training, 80 => $second, 100 => $second]], $now['checkout']);
        $this->assertSame(15, $now['leg']['value']);
    }

    public function test_others_see_them_like_the_statistics(): void
    {
        [$a, $b] = User::factory(2)->create();
        $this->actingAs($a);
        $this->play([$a, $b], 501, '2026-01-01T10:00:00Z', 180, 60, 180, 60, 141);
        $url = '/api/v1/players/'.$a->profile()->id.'/achievements';
        $this->getJson('/api/v1/players/b0700000-0000-4000-8000-000000000099/achievements')->assertNotFound();

        $this->flushSession()->actingAs($b)->getJson($url)->assertOk()
            ->assertJsonPath('0.tiers.0.reached', ['matchId' => null, 'date' => '2026-01-01T10:00:00.000000Z']);
        DB::table('users')->where('id', $a->id)->update(['settings' => json_encode(['statsVisibility' => 'private'] + User::DEFAULTS)]);
        $this->getJson($url)->assertNotFound();
    }
}

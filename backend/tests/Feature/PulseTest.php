<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/** How the app on one device learns what has happened on another. */
final class PulseTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<string, string> */
    private array $before = [];

    private function as(User $u): static
    {
        return $this->flushSession()->actingAs($u);
    }

    /**
     * What has changed for this person since the last look.
     *
     * @return list<string>
     */
    private function changed(User $u): array
    {
        $marks = $this->as($u->fresh())->getJson('/api/v1/pulse')->assertOk()->json();
        $key = (string) $u->id;
        $changed = array_keys(array_diff_assoc($marks, json_decode($this->before[$key] ?? '[]', true)));
        $this->before[$key] = json_encode($marks);

        return $changed;
    }

    private function match(User $creator, User ...$players): string
    {
        $id = (string) Str::uuid();
        $this->as($creator)->postJson('/api/v1/matches', [
            'id' => $id,
            'context' => 'match',
            'config' => ['mode' => 'x01', 'start' => 101, 'in' => 'straight', 'out' => 'straight', 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]],
            'sides' => array_map(fn ($u) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $u->profile()->id]]], $players),
            'startedAt' => '2026-01-01T10:00:00Z',
            'deviceId' => 'one',
        ])->assertOk();

        return $id;
    }

    public function test_every_change_moves_the_mark_it_belongs_to(): void
    {
        [$ada, $ben, $cleo] = User::factory(3)->create();
        $this->getJson('/api/v1/pulse')->assertUnauthorized();
        $this->assertSame(['matches', 'results', 'players', 'tournaments', 'account'], $this->changed($ada));
        $this->changed($ben);
        $this->changed($cleo);
        $this->assertSame([], $this->changed($ada));

        $id = $this->match($ben, $ben, $ada);
        $this->assertSame(['matches'], $this->changed($ada));
        $this->as($ben)->postJson("/api/v1/matches/$id/abort", ['deviceId' => 'one', 'leaseEpoch' => 1])->assertOk();
        $this->assertSame(['matches'], $this->changed($ada));
        $this->as($ben)->deleteJson("/api/v1/matches/$id")->assertNoContent();
        $this->assertSame(['matches'], $this->changed($ada));
        // Nobody learns of matches they may not see.
        $this->assertSame([], $this->changed($cleo));

        $id = $this->match($ben, $ben, $ada);
        $this->changed($ada);
        $member = $this->getJson("/api/v1/matches/$id")->json('sides.0.members.0.id');
        $visit = ['id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => '2026-01-01T10:01:00Z', 'payload' => ['participant' => $member, 'kind' => 'darts', 'darts' => ['T20', 'S20', 'S1']]];
        $events = [$visit, ['payload' => ['participant' => $this->getJson("/api/v1/matches/$id")->json('sides.1.members.0.id'), 'kind' => 'total', 'total' => 1], 'id' => (string) Str::uuid()] + $visit, ['payload' => ['participant' => $member, 'kind' => 'total', 'total' => 20, 'dartsUsed' => 1, 'doubleAttempts' => 1], 'id' => (string) Str::uuid()] + $visit];
        $this->as($ben)->postJson("/api/v1/matches/$id/events", ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events])
            ->assertOk()->assertJsonPath('status', 'finished');
        $this->assertSame(['matches', 'results'], $this->changed($ada));
        // The rankings show the results of everybody.
        $this->assertSame(['results'], $this->changed($cleo));

        $this->as($cleo)->postJson('/api/v1/players', ['id' => (string) Str::uuid(), 'name' => 'Gast'])->assertSuccessful();
        $this->assertSame(['players'], $this->changed($ada));
        $this->as($ada)->patchJson('/api/v1/me', ['settings' => ['theme' => 'dark']])->assertOk();
        $this->assertSame(['account'], $this->changed($ada));
        $this->as($ada)->postJson('/api/v1/tournaments', [
            'id' => (string) Str::uuid(), 'name' => 'Cup', 'kind' => 'knockout',
            'config' => ['mode' => 'x01', 'start' => 101, 'in' => 'straight', 'out' => 'straight', 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]],
            'entrants' => [['name' => null, 'playerIds' => [$ada->profile()->id]], ['name' => null, 'playerIds' => [$ben->profile()->id]]],
        ])->assertSuccessful();
        $this->assertSame(['tournaments'], $this->changed($ada));
        $this->assertContains('tournaments', $this->changed($ben));
        // Cleo does not take part, only has seen no guest yet.
        $this->assertSame(['players'], $this->changed($cleo));
    }

    public function test_nothing_is_told_about_what_others_keep_to_themselves(): void
    {
        [$ada, $ben, $cleo] = User::factory(3)->create();
        foreach ([$ada, $ben, $cleo] as $u) {
            $this->changed($u);
        }
        $finish = function (User $u): string {
            $id = $this->match($u, $u);
            $member = $this->getJson("/api/v1/matches/$id")->json('sides.0.members.0.id');
            $visit = fn (int $total) => ['id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => '2026-01-01T10:01:00Z', 'payload' => ['participant' => $member, 'kind' => 'total', 'total' => $total]];
            $this->postJson("/api/v1/matches/$id/events", ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => [$visit(100), ['payload' => ['dartsUsed' => 1] + $visit(1)['payload']] + $visit(1)]])
                ->assertOk()->assertJsonPath('status', 'finished');

            return $id;
        };
        $finish($ben);
        $this->assertSame(['results'], $this->changed($ada));
        // Who may see the figures has changed, and with it what the others have on the screen.
        $this->as($ben)->patchJson('/api/v1/me', ['settings' => ['statsVisibility' => 'private']])->assertOk();
        $this->assertSame(['results'], $this->changed($ada));
        $this->changed($ben);
        $one = $finish($ben);
        $this->assertSame([], $this->changed($ada));
        $this->assertSame(['matches', 'results'], $this->changed($ben));

        // One goes, another one comes: as many as before, and just as often changed.
        $this->as($ben)->deleteJson("/api/v1/matches/$one")->assertNoContent();
        $finish($ben);
        $this->assertSame(['matches', 'results'], $this->changed($ben));

        // Only those who asked for a guest or may decide learn of the request.
        $guest = (string) Str::uuid();
        $this->as($ben)->postJson('/api/v1/players', ['id' => $guest, 'name' => 'Gast'])->assertSuccessful();
        foreach ([$ada, $ben, $cleo] as $u) {
            $this->changed($u);
        }
        $this->as($cleo)->postJson("/api/v1/players/$guest/claims")->assertSuccessful();
        $this->assertSame([], $this->changed($ada));
        $this->assertSame(['players'], $this->changed($ben));
        $this->assertSame(['players'], $this->changed($cleo));
    }

    public function test_a_device_learns_which_of_its_copies_are_out_of_date(): void
    {
        [$ada, $ben, $cleo] = User::factory(3)->create();
        [$a, $b] = [$this->match($ada, $ada, $ben), $this->match($ada, $ada, $ben)];
        $ask = fn (User $u) => $this->as($u)->postJson('/api/v1/matches/revisions', ['ids' => [$a, $b, (string) Str::uuid()]])->assertOk();
        $before = $ask($ben)->json();
        $this->assertEqualsCanonicalizing([$a, $b], array_keys($before));
        $this->as($ada)->postJson("/api/v1/matches/$a/abort", ['deviceId' => 'one', 'leaseEpoch' => 1])->assertOk();
        $this->as($ada)->deleteJson("/api/v1/matches/$b")->assertNoContent();
        $after = $ask($ben)->json();
        $this->assertSame([$a], array_keys($after));
        $this->assertGreaterThan($before[$a], $after[$a]);
        $this->assertSame('{}', $ask($cleo)->getContent());
    }
}

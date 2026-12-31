<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Bots;
use App\Services\PlayerData;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class BotTest extends TestCase
{
    use RefreshDatabase;

    /** @return array<mixed> */
    private function match(array $players, string $context = 'training'): array
    {
        return [
            'id' => (string) Str::uuid(), 'deviceId' => 'one', 'startedAt' => now()->toISOString(), 'context' => $context,
            'sides' => array_map(fn ($p) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $p]]], $players),
            'config' => ['mode' => 'x01', 'start' => 100, 'in' => 'straight', 'out' => 'double', 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]],
        ];
    }

    private function win(array $match, int $side): void
    {
        $visit = fn ($i, $darts) => ['id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => now()->toISOString(), 'payload' => ['participant' => $match['sides'][$i]['members'][0]['id'], 'kind' => 'darts', 'darts' => $darts]];
        $events = $side === 0 ? [$visit(0, ['T20', 'D20'])] : [$visit(0, ['S20', 'S1', 'S5']), $visit(1, ['T20', 'D20'])];
        $this->postJson("/api/v1/matches/{$match['id']}/events", ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events])
            ->assertOk()->assertJsonPath('status', 'finished')->assertJsonPath('winner', $side);
    }

    public function test_a_match_against_a_bot_counts_as_training_and_not_as_a_win(): void
    {
        $user = User::factory()->create();
        $me = $user->profile()->id;
        $bot = Bots::ids()[6];
        $this->actingAs($user);
        $this->postJson('/api/v1/matches', $this->match([$me, $bot], 'match'))->assertUnprocessable();
        $this->postJson('/api/v1/matches', $this->match([$bot, Bots::ids()[0]]))->assertUnprocessable();
        $this->assertDatabaseMissing('players', ['id' => $bot]);

        foreach ([0, 1] as $winner) {
            $match = $this->match([$me, $bot]);
            $this->postJson('/api/v1/matches', $match)->assertOk()
                ->assertJsonPath('sides.1.members.0.type', 'bot')
                ->assertJsonPath('sides.1.members.0.name', 'Dart Bot 7')
                ->assertJsonPath('sides.1.members.0.consent', 'accepted');
            $this->win($match, $winner);
        }
        $this->assertSame(1, DB::table('players')->where('id', $bot)->count());
        $this->getJson("/api/v1/players/$me/stats")->assertOk()
            ->assertJsonPath('matches.played', 0)
            ->assertJsonPath('opponents', [])
            ->assertJsonPath('training.sessions', 2)
            ->assertJsonPath('x01.visits', 2);
    }

    public function test_nobody_can_change_or_take_over_a_bot(): void
    {
        $admin = User::factory()->create(['role' => 'admin', 'password' => Hash::make('longpassword')]);
        $me = $admin->profile()->id;
        $bot = Bots::ids()[0];
        $this->actingAs($admin)->postJson('/api/v1/me/confirm-password', ['password' => 'longpassword'])->assertNoContent();
        $this->postJson('/api/v1/players', ['id' => $bot, 'name' => 'Mine'])->assertConflict();
        $this->postJson('/api/v1/matches', $this->match([$me, $bot]))->assertOk();

        $this->assertNotContains($bot, array_column($this->getJson('/api/v1/players')->assertOk()->json(), 'id'));
        $this->getJson("/api/v1/players/$bot/stats")->assertNotFound();
        foreach ([$bot, strtoupper($bot)] as $id) {
            $this->patchJson("/api/v1/players/$id", ['name' => 'Mine'])->assertNotFound();
            $this->postJson("/api/v1/players/$id/claims")->assertNotFound();
            $this->postJson("/api/v1/players/$id/merge", ['into' => $me])->assertNotFound();
            $this->postJson("/api/v1/players/$id/reset")->assertNotFound();
        }
        $this->postJson('/api/v1/invitations', ['guestPlayerId' => $bot])->assertNotFound();
        $guest = (string) Str::uuid();
        $this->postJson('/api/v1/players', ['id' => $guest, 'name' => 'Tom'])->assertOk();
        $this->postJson("/api/v1/players/$guest/merge", ['into' => $bot])->assertNotFound();
        $this->assertDatabaseHas('players', ['id' => $bot, 'name' => 'Dart Bot 1', 'user_id' => null, 'merged_into_id' => null]);
    }

    public function test_a_guest_of_an_older_version_with_the_id_of_a_bot_sees_no_matches(): void
    {
        [$owner, $user] = User::factory()->count(2)->create();
        [$taken, $merged] = Bots::ids();
        DB::table('players')->where('user_id', $owner->id)->update(['user_id' => null]);
        DB::table('players')->insert(['id' => $taken, 'name' => 'Tom', 'user_id' => $owner->id]);
        $me = $user->profile()->id;
        DB::table('players')->insert(['id' => $merged, 'name' => 'Tim', 'merged_into_id' => $me]);
        $this->actingAs($user);
        foreach ([$taken, $merged] as $bot) {
            $other = (string) Str::uuid();
            $this->postJson('/api/v1/players', ['id' => $other, 'name' => 'Kim'])->assertOk();
            $this->postJson('/api/v1/matches', $this->match([$other, $bot]))->assertConflict()->assertJsonPath('code', 'id_conflict');
        }
        $this->assertDatabaseCount('matches', 0);

        // A match they already share stays when the other one is emptied.
        $match = (string) Str::uuid();
        DB::table('matches')->insert(['id' => $match, 'fingerprint' => '', 'mode' => 'x01', 'context' => 'match', 'config' => '{}', 'side_names' => '[null,null]', 'side_count' => 2, 'status' => 'finished', 'version' => 0, 'revision' => 1, 'lease_epoch' => 1, 'controller_device_id' => 'one', 'created_by' => $user->id, 'summary' => '[]', 'started_at' => now()]);
        foreach ([$me, $taken] as $side => $player) {
            DB::table('match_participants')->insert(['id' => (string) Str::uuid(), 'match_id' => $match, 'player_id' => $player, 'side' => $side, 'position' => 0, 'consent' => 'accepted']);
        }
        PlayerData::reset($me);
        $this->assertDatabaseHas('matches', ['id' => $match]);
        // A guest that was merged into the id of a bot does not bring it into a real match.
        $guest = (string) Str::uuid();
        $free = Bots::ids()[5];
        DB::table('players')->insert(['id' => $free, 'name' => 'Dart Bot 6']);
        DB::table('players')->insert(['id' => $guest, 'name' => 'Kim', 'merged_into_id' => $free]);
        $this->postJson('/api/v1/matches', $this->match([$me, $guest], 'match'))->assertUnprocessable();
    }

    public function test_somebody_else_on_the_same_device_has_to_take_over_first(): void
    {
        [$user, $admin] = [User::factory()->create(), User::factory()->create(['role' => 'admin'])];
        $match = $this->match([$user->profile()->id, Bots::ids()[2]]);
        $this->actingAs($user)->postJson('/api/v1/matches', $match)->assertOk()->assertJsonPath('controllerDeviceId', 'one');
        $url = "/api/v1/matches/{$match['id']}";
        $this->flushSession()->actingAs($admin)->getJson($url)->assertOk()->assertJsonPath('controllerDeviceId', null);
        $this->postJson("$url/claim", ['deviceId' => 'one'])->assertOk()->assertJsonPath('controllerDeviceId', 'one');
        $this->flushSession()->actingAs($user)->getJson($url)->assertOk()->assertJsonPath('controllerDeviceId', null);
    }

    public function test_matches_against_a_bot_go_when_the_player_is_emptied(): void
    {
        $user = User::factory()->create(['password' => Hash::make('longpassword')]);
        $me = $user->profile()->id;
        $this->actingAs($user)->postJson('/api/v1/me/confirm-password', ['password' => 'longpassword'])->assertNoContent();
        $match = $this->match([$me, Bots::ids()[3]]);
        $this->postJson('/api/v1/matches', $match)->assertOk();
        $this->win($match, 0);
        $this->postJson("/api/v1/players/$me/reset")->assertNoContent();
        $this->assertDatabaseCount('matches', 0);
    }
}

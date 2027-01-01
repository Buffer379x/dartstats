<?php

namespace Tests\Feature;

use App\Http\ApiError;
use App\Models\User;
use App\Services\Backups;
use App\Services\PlayerData;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class PlayerDataTest extends TestCase
{
    use RefreshDatabase;

    private string $storage;

    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->storage = storage_path();
        $this->dir = sys_get_temp_dir().'/ds-'.Str::random();
        File::ensureDirectoryExists($this->dir.'/framework');
        $this->app->useStoragePath($this->dir);
    }

    protected function tearDown(): void
    {
        $this->app->useStoragePath($this->storage);
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    private function user(string $role = 'user'): User
    {
        return User::factory()->create(['role' => $role, 'password' => Hash::make('longpassword')]);
    }

    private function signIn(User $user, bool $confirm = true): void
    {
        $this->flushSession()->actingAs($user);
        if ($confirm) {
            $this->postJson('/api/v1/me/confirm-password', ['password' => 'longpassword'])->assertNoContent();
        }
    }

    private function guest(string $name): string
    {
        $id = (string) Str::uuid();
        $this->postJson('/api/v1/players', ['id' => $id, 'name' => $name])->assertOk();

        return $id;
    }

    /** The first of them checks out 100, or the match stays open. */
    private function play(array $players, bool $finish = true): string
    {
        $id = (string) Str::uuid();
        $sides = array_map(fn ($p) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $p]]], $players);
        $this->postJson('/api/v1/matches', [
            'id' => $id, 'sides' => $sides, 'deviceId' => 'one', 'startedAt' => now()->toISOString(), 'context' => 'match',
            'config' => ['mode' => 'x01', 'start' => 100, 'in' => 'straight', 'out' => 'double', 'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1]],
        ])->assertOk();
        if ($finish) {
            $this->postJson("/api/v1/matches/$id/events", ['deviceId' => 'one', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => [[
                'id' => (string) Str::uuid(), 'type' => 'visit', 'createdAt' => now()->toISOString(),
                'payload' => ['participant' => $sides[0]['members'][0]['id'], 'kind' => 'darts', 'darts' => ['T20', 'D20']],
            ]]])->assertOk()->assertJsonPath('status', 'finished');
        }

        return $id;
    }

    public function test_merging_moves_everything_to_the_other_profile(): void
    {
        [$member, $friend, $admin] = [$this->user(), $this->user(), $this->user('admin')];
        $this->signIn($member, false);
        [$one, $two] = [$this->guest('Tom'), $this->guest('Tomm')];
        $this->play([$one, $member->profile()->id]);
        $this->play([$two, $member->profile()->id]);
        $url = "/api/v1/players/$one/merge";
        $this->postJson($url, ['into' => $two])->assertForbidden()->assertJsonPath('code', 'password_confirmation_required');
        $this->signIn($member);
        $this->postJson($url, ['into' => $one])->assertUnprocessable();
        // Nobody writes results into the profile of somebody else.
        $this->postJson($url, ['into' => $friend->profile()->id])->assertForbidden()->assertJsonPath('code', 'forbidden');
        $this->postJson('/api/v1/players/'.$member->profile()->id.'/merge', ['into' => $one])->assertForbidden();
        $this->postJson('/api/v1/invitations', ['guestPlayerId' => $one]);
        $this->postJson($url, ['into' => $two])->assertNoContent();
        $this->getJson("/api/v1/players/$two/stats")->assertJsonPath('matches.won', 2);
        $this->getJson("/api/v1/players/$one/stats")->assertNotFound();
        $this->assertSame(0, DB::table('invitations')->where('guest_player_id', $one)->count());

        $this->signIn($admin);
        $this->postJson("/api/v1/players/$two/merge", ['into' => $member->profile()->id])->assertConflict()->assertJsonPath('code', 'claim_conflict');
        $this->postJson("/api/v1/players/$two/merge", ['into' => $friend->profile()->id])->assertNoContent();
        $this->getJson('/api/v1/players/'.$friend->profile()->id.'/stats')->assertJsonPath('matches.won', 2);
        // A device that was offline sends its guest again and learns who that is now.
        $this->signIn($member);
        $this->postJson('/api/v1/players', ['id' => $one, 'name' => 'Tom'])->assertOk()->assertJsonPath('id', $friend->profile()->id);
        $this->signIn($admin);
        // An account does not disappear into another profile.
        $this->postJson('/api/v1/players/'.$friend->profile()->id.'/merge', ['into' => $member->profile()->id])->assertForbidden();
    }

    public function test_who_confirms_matches_also_confirms_merged_ones(): void
    {
        [$member, $admin] = [$this->user(), $this->user('admin')];
        $member->forceFill(['settings' => ['consentMode' => 'confirm'] + $member->settings])->save();
        $mine = $member->profile()->id;
        $this->signIn($admin);
        [$one, $two] = [$this->guest('One'), $this->guest('Two')];
        $this->play([$one]);
        $this->play([$two]);
        $this->postJson("/api/v1/players/$one/merge", ['into' => $mine])->assertNoContent();
        $this->assertDatabaseHas('match_participants', ['player_id' => $mine, 'consent' => 'pending']);
        $this->getJson("/api/v1/players/$mine/stats")->assertJsonPath('x01.visits', 0);
        // Who asks for it has agreed.
        $this->signIn($member);
        $claim = $this->postJson("/api/v1/players/$two/claims")->assertOk()->json('id');
        $this->signIn($admin);
        $this->postJson("/api/v1/claims/$claim/approve")->assertNoContent();
        $this->getJson("/api/v1/players/$mine/stats")->assertJsonPath('x01.visits', 1);
    }

    public function test_nothing_is_deleted_that_the_backup_does_not_contain(): void
    {
        $member = $this->user();
        $this->signIn($member, false);
        $id = $this->play([$member->profile()->id], false);
        $guest = $this->guest('Old');
        foreach ([fn () => DB::table('matches')->where('id', $id)->increment('revision'), fn () => $this->guest('New'), fn () => DB::table('players')->where('id', $guest)->update(['name' => 'Renamed']),
            fn () => DB::table('players')->where('id', $guest)->update(['archived_at' => now()]),
            fn () => DB::table('invitations')->insert(['token_hash' => str_repeat('a', 64), 'kind' => 'registration', 'role' => 'user', 'guest_player_id' => $guest, 'created_by' => $member->id, 'expires_at' => now()->addDay(), 'created_at' => now()]),
            fn () => DB::table('player_claims')->insert(['guest_id' => $guest, 'user_id' => $member->id, 'status' => 'pending', 'created_at' => now()])] as $meanwhile) {
            try {
                PlayerData::resetAll(true, $meanwhile);
                $this->fail();
            } catch (ApiError $e) {
                $this->assertSame('data_changed', $e->getMessage());
            }
        }
        $this->assertDatabaseCount('matches', 1);
    }

    public function test_emptying_one_player_keeps_the_matches_of_the_others(): void
    {
        [$ada, $ben, $admin] = [$this->user(), $this->user(), $this->user('admin')];
        [$a, $b] = [$ada->profile()->id, $ben->profile()->id];
        $this->signIn($ada, false);
        $alone = $this->play([$a]);
        $shared = $this->play([$a, $b]);
        $running = $this->play([$a, $b], false);
        $this->postJson("/api/v1/players/$a/reset")->assertForbidden()->assertJsonPath('code', 'password_confirmation_required');
        $this->signIn($ben);
        $this->postJson("/api/v1/players/$a/reset")->assertForbidden()->assertJsonPath('code', 'forbidden');
        $this->signIn($ada);
        $this->postJson("/api/v1/players/$a/reset")->assertNoContent();
        $this->getJson("/api/v1/players/$a/stats")->assertJsonPath('matches.played', 0)->assertJsonPath('x01.visits', 0)->assertJsonPath('darts', []);
        $this->getJson("/api/v1/players/$b/stats")->assertJsonPath('matches.lost', 1);
        // This is how other devices learn which of their copies are out of date.
        $known = $this->postJson('/api/v1/matches/known', ['ids' => [$alone, $shared, $running]])->assertOk()->json();
        $this->assertEqualsCanonicalizing([$shared, $running], $known);
        $this->flushSession()->actingAs($this->user())->postJson('/api/v1/matches/known', ['ids' => [$shared]])->assertExactJson([]);
        // A running match is played on and counts.
        $this->assertDatabaseHas('match_participants', ['match_id' => $running, 'player_id' => $a, 'consent' => 'accepted']);
        $this->signIn($admin);
        $this->postJson("/api/v1/players/$b/reset")->assertNoContent();
        $this->getJson("/api/v1/players/$b/stats")->assertJsonPath('matches.played', 0);
    }

    public function test_emptying_everything_starts_with_a_backup_and_keeps_the_accounts(): void
    {
        [$member, $admin] = [$this->user(), $this->user('admin')];
        $this->signIn($member);
        [$tom, $kim] = [$this->guest('Tom'), $this->guest('Kim')];
        $this->play([$tom, $member->profile()->id]);
        $this->play([$kim], false);
        $this->postJson("/api/v1/players/$kim/merge", ['into' => $tom])->assertNoContent();
        $this->postJson('/api/v1/admin/reset', ['guests' => true])->assertForbidden();
        $this->signIn($admin, false);
        $this->postJson('/api/v1/admin/reset', ['guests' => false])->assertForbidden()->assertJsonPath('code', 'password_confirmation_required');
        $this->signIn($admin);
        $this->postJson('/api/v1/admin/reset')->assertUnprocessable();
        $this->assertDatabaseCount('matches', 2);

        $this->postJson('/api/v1/admin/reset', ['guests' => false])->assertNoContent();
        foreach (['matches', 'match_participants', 'match_events', 'match_results', 'match_visits', 'match_darts'] as $table) {
            $this->assertDatabaseCount($table, 0);
        }
        $this->assertDatabaseHas('players', ['id' => $tom]);
        $backup = app(Backups::class)->all()[0];
        $this->assertSame('pre-reset', $backup['reason']);
        $zip = app(Backups::class)->open(app(Backups::class)->path($backup['name']));
        $this->assertSame(2, substr_count($zip->getFromName('tables/matches.jsonl'), "\n"));

        $this->postJson('/api/v1/admin/reset', ['guests' => true])->assertNoContent();
        $this->assertSame(2, DB::table('players')->count());
        $this->assertDatabaseCount('users', 2);
        $this->getJson('/api/v1/players/'.$member->profile()->id.'/stats')->assertJsonPath('matches.played', 0);
    }
}

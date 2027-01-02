<?php

namespace Tests\Feature;

use App\Http\ApiError;
use App\Models\User;
use App\Services\Backups;
use App\Services\MatchWriter;
use App\Services\PlayerData;
use App\Services\Tournaments;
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
        $this->postJson("/api/v1/players/$a/reset")->assertUnprocessable();
        $this->signIn($ben);
        $this->postJson("/api/v1/players/$a/reset")->assertForbidden()->assertJsonPath('code', 'forbidden');
        // For the own profile the password is asked each time, however recently it was confirmed.
        $this->signIn($ada);
        $this->postJson("/api/v1/players/$a/reset")->assertUnprocessable();
        $this->postJson("/api/v1/players/$a/reset", ['password' => 'wrongpassword'])->assertUnauthorized()->assertJsonPath('code', 'invalid_credentials');
        $this->getJson("/api/v1/players/$a/stats")->assertJsonPath('matches.played', 1);
        $this->postJson("/api/v1/players/$a/reset", ['password' => 'longpassword'])->assertNoContent();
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

    public function test_emptying_everything_can_take_all_other_accounts(): void
    {
        [$member, $admin] = [$this->user(), $this->user('admin')];
        $this->signIn($member);
        $tom = $this->guest('Tom');
        $this->play([$tom, $member->profile()->id]);
        $this->putJson('/api/v1/equipment/'.Str::uuid(), ['name' => 'Arrows', 'barrel' => null, 'shaft' => null, 'flight' => null, 'weight' => null])->assertSuccessful();
        // They were a guest once, somebody has asked for that, and have taken over another one.
        $this->postJson("/api/v1/players/$tom/merge", ['into' => $this->guest('Kim')])->assertNoContent();
        DB::table('players')->where('id', $tom)->update(['merged_into_id' => $member->profile()->id]);
        DB::table('player_claims')->insert(['guest_id' => $member->profile()->id, 'user_id' => $admin->id, 'status' => 'rejected', 'created_at' => now()]);
        $this->signIn($admin);
        $this->postJson('/api/v1/admin/reset', ['guests' => false, 'accounts' => true])->assertUnprocessable();
        $this->assertDatabaseCount('matches', 1);
        $this->postJson('/api/v1/admin/reset', ['guests' => true, 'accounts' => true])->assertNoContent();
        $this->assertSame([$admin->id], DB::table('users')->pluck('id')->all());
        $this->assertSame([$admin->id], DB::table('players')->pluck('user_id')->all());
        foreach (['matches', 'equipment', 'player_claims'] as $table) {
            $this->assertDatabaseCount($table, 0);
        }
        $this->getJson('/api/v1/session')->assertJsonPath('user.id', $admin->id);
    }

    public function test_emptying_everything_never_leaves_only_a_blocked_account(): void
    {
        [$admin, $other] = [$this->user('admin'), $this->user('admin')];
        $block = fn () => DB::table('users')->where('id', $admin->id)->update(['is_active' => false]);
        // The other administrator is faster: while the backup is being made, and right before it all begins.
        foreach ([$block, fn () => null] as $meanwhile) {
            try {
                PlayerData::resetAll(true, $meanwhile, $admin);
                $this->fail();
            } catch (ApiError $error) {
                $this->assertSame('data_changed', $error->getMessage());
            }
        }
        $this->assertDatabaseHas('users', ['id' => $other->id]);
    }

    public function test_an_invented_tournament_leaves_out_what_is_really_being_played(): void
    {
        $admin = $this->user('admin');
        $this->signIn($admin);
        foreach (['Tom', 'Kim', 'Eva'] as $name) {
            $this->guest($name);
        }
        $begun = false;
        // Somebody begins one of its matches as soon as it is there.
        DB::listen(function ($query) use (&$begun, $admin) {
            if ($begun || ! str_starts_with($query->sql, 'update') || ! str_contains($query->sql, 'demo')) {
                return;
            }
            $begun = true;
            $t = DB::table('tournaments')->first();
            $shown = Tournaments::resource($t, $admin);
            $fixture = $shown['rounds'][0][0];
            app(MatchWriter::class)->create($admin, [
                'id' => (string) Str::uuid(), 'config' => $shown['config'], 'context' => 'match', 'startedAt' => now()->toISOString(), 'deviceId' => 'one',
                'sides' => array_map(fn ($e) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $shown['entrants'][$e]['members'][0]['playerId']]]], $fixture['entrants']),
                'tournament' => ['id' => $t->id, 'fixture' => $fixture['id']],
            ]);
        });
        // Only the other semi-final can be played.
        $this->postJson('/api/v1/admin/test-data', ['part' => 'knockout', 'name' => 'Cup'])->assertOk()->assertExactJson(['matches' => 1, 'tournaments' => 1]);
        $this->assertTrue($begun);
    }

    public function test_test_data_is_marked_and_goes_without_what_was_really_played(): void
    {
        [$member, $admin] = [$this->user(), $this->user('admin')];
        $member->forceFill(['settings' => ['consentMode' => 'confirm'] + $member->settings])->save();
        $this->signIn($member);
        $real = $this->play([$member->profile()->id, $this->guest('Tom')]);
        $this->guest('Kim');
        $this->getJson('/api/v1/session')->assertJsonPath('user.demo', false);
        $this->postJson('/api/v1/admin/test-data', ['part' => 'matches'])->assertForbidden();
        $this->signIn($admin, false);
        foreach ([fn () => $this->getJson('/api/v1/admin/test-data'), fn () => $this->postJson('/api/v1/admin/test-data', ['part' => 'matches']), fn () => $this->deleteJson('/api/v1/admin/test-data')] as $request) {
            $request()->assertForbidden()->assertJsonPath('code', 'password_confirmation_required');
        }
        $this->signIn($admin);
        $this->getJson('/api/v1/admin/test-data')->assertExactJson(['matches' => 0, 'tournaments' => 0]);
        $this->postJson('/api/v1/admin/test-data', ['part' => 'league'])->assertUnprocessable();
        $before = $this->getJson('/api/v1/pulse')->json('account');
        $this->postJson('/api/v1/admin/test-data', ['part' => 'matches'])->assertOk()->assertExactJson(['matches' => 8, 'tournaments' => 0]);
        $this->assertNotSame($before, $this->getJson('/api/v1/pulse')->json('account'));
        // Four players: a knockout with a match for the third place, and a league with one match to come.
        $this->postJson('/api/v1/admin/test-data', ['part' => 'knockout', 'name' => 'Cup'])->assertOk()->assertExactJson(['matches' => 12, 'tournaments' => 1]);
        $this->postJson('/api/v1/admin/test-data', ['part' => 'league', 'name' => 'League'])->assertOk()->assertExactJson(['matches' => 17, 'tournaments' => 2]);
        $this->assertSame([], DB::table('matches')->where('status', '!=', 'finished')->get(['config', 'version', 'summary'])->all());
        $this->assertSame(0, DB::table('matches')->where('finished_at', '>', now()->addSecond())->count());
        $this->assertDatabaseMissing('match_participants', ['consent' => 'pending']);
        $finished = array_column($this->getJson('/api/v1/tournaments')->assertOk()->json(), 'finished', 'name');
        $this->assertSame([true, false], [$finished['Cup'], $finished['League']]);
        // A real match would keep the invented legs its ghost throws.
        $this->getJson('/api/v1/me/ghosts')->assertOk()->assertExactJson([]);
        // What was invented is not what was played last.
        $this->getJson('/api/v1/me/last-match')->assertNoContent();
        $this->flushSession()->actingAs($member)->getJson('/api/v1/session')->assertJsonPath('user.demo', true);
        $this->signIn($admin);
        $this->deleteJson('/api/v1/admin/test-data')->assertNoContent();
        $this->assertSame([$real], DB::table('matches')->pluck('id')->all());
        foreach (['tournaments', 'tournament_players'] as $table) {
            $this->assertDatabaseCount($table, 0);
        }
        $this->getJson('/api/v1/session')->assertJsonPath('user.demo', false);
    }
}

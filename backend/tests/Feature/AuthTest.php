<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class AuthTest extends TestCase
{
    use RefreshDatabase;

    public function test_health_session_spa_and_errors(): void
    {
        $this->get('/api/v1/health')->assertOk()->assertJsonPath('status', 'ok')->assertHeader('Content-Security-Policy');
        DB::table('migrations')->delete();
        $this->get('/api/v1/health')->assertStatus(503);
        $r = $this->get('/api/v1/session')
            ->assertOk()
            ->assertJsonPath('user', null)
            ->assertJsonPath('sessionLifetimeMinutes', 43200)
            ->assertCookie('XSRF-TOKEN');
        $this->assertStringContainsString('no-store', $r->headers->get('Cache-Control'));
        $this->get('/api/unknown')->assertNotFound()->assertJsonPath('code', 'not_found');
        $this->postJson('/api/v1/unknown')->assertNotFound();
        $this->get('/dashboard/a')->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->get('/dashboard/a.js')->assertNotFound();
    }

    public function test_login_and_throttle(): void
    {
        $user = User::factory()->create(['username' => 'tester']);
        $d = ['username' => 'tester', 'password' => 'password123', 'remember' => false];
        $this->postJson('/api/v1/login', ['remember' => 1] + $d)->assertUnprocessable();
        $r = $this->postJson('/api/v1/login', $d)->assertOk()->assertJsonPath('user.id', $user->id);
        $this->assertSame(32, strlen(base64_decode($r->json('offlineKey'))));
        DB::table('sessions')->insert(['id' => 'other', 'user_id' => $user->id, 'payload' => '', 'last_activity' => time()]);
        $this->putJson('/api/v1/me/password', ['currentPassword' => 'password123', 'password' => 'another123'])->assertNoContent();
        $this->assertDatabaseMissing('sessions', ['id' => 'other']);
        $this->getJson('/api/v1/session')->assertJsonPath('offlineKey', $r->json('offlineKey'));
        $this->postJson('/api/v1/logout')->assertNoContent();
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/login', ['username' => 'unknown'] + $d)
                ->assertUnauthorized()
                ->assertJsonPath('code', 'invalid_credentials');
        }
        $this->postJson('/api/v1/login', ['username' => 'unknown'] + $d)->assertStatus(429);
    }

    public function test_the_username_can_be_changed_with_the_password(): void
    {
        $user = User::factory()->create(['username' => 'tester']);
        User::factory()->create(['username' => 'taken']);
        $this->putJson('/api/v1/me/username', ['username' => 'neu', 'password' => 'password123'])->assertUnauthorized();
        $this->actingAs($user);
        $change = fn (string $name, string $password = 'password123') => $this->putJson('/api/v1/me/username', ['username' => $name, 'password' => $password]);
        $change('neu', 'wrong')->assertUnauthorized()->assertJsonPath('code', 'invalid_credentials');
        $change('Taken')->assertConflict()->assertJsonPath('code', 'username_taken');
        $change('mit Leerzeichen')->assertUnprocessable();
        $this->assertDatabaseHas('users', ['id' => $user->id, 'username' => 'tester']);
        $change('Neu.Er')->assertOk()->assertJsonPath('username', 'neu.er')->assertJsonPath('id', $user->id);
        // The same again is no mistake.
        $change('neu.er')->assertOk();
        $this->getJson('/api/v1/session')->assertJsonPath('user.username', 'neu.er');
        $this->postJson('/api/v1/logout')->assertNoContent();
        $d = ['password' => 'password123', 'remember' => false];
        $this->postJson('/api/v1/login', ['username' => 'tester'] + $d)->assertUnauthorized();
        $this->postJson('/api/v1/login', ['username' => 'NEU.er'] + $d)->assertOk()->assertJsonPath('user.id', $user->id);
    }

    public function test_a_slow_request_does_not_undo_signing_out(): void
    {
        config(['session.driver' => 'database']);
        $cookie = config('session.cookie');
        $id = null;
        $send = function (string $method, string $path, array $data = []) use (&$id, $cookie) {
            // Every request starts from nothing, like on the server.
            app('session')->forgetDrivers();
            app('auth')->forgetGuards();
            app()->forgetInstance('session.store');

            return ($id ? $this->withCredentials()->withCookie($cookie, $id) : $this)->json($method, '/api/v1/'.$path, $data)->assertSuccessful();
        };
        User::factory()->create(['username' => 'tester']);
        $id = $send('POST', 'login', ['username' => 'tester', 'password' => 'password123', 'remember' => false])
            ->getCookie($cookie)->getValue();
        $send('GET', 'session')->assertJsonPath('user.username', 'tester');
        // What a request that is still running has read and will write back at its end.
        $signedIn = DB::table('sessions')->where('id', $id)->value('payload');
        $this->assertNotNull($signedIn);

        $send('POST', 'logout');
        $send('GET', 'session')->assertJsonPath('user', null);
        DB::table('sessions')->where('id', $id)->update(['payload' => $signedIn]);
        $send('GET', 'session')->assertJsonPath('user', null);
    }

    public function test_invites_admin_reset_and_disable(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $id = (string) Str::uuid();
        $this->actingAs($admin)->postJson('/api/v1/players', ['name' => 'Guest', 'id' => $id])->assertOk();
        $url = $this->postJson('/api/v1/invitations', ['guestPlayerId' => $id])->assertOk()->json('url');
        $token = explode('#', $url)[1];
        $this->assertDatabaseMissing('invitations', ['token_hash' => $token]);
        $this->getJson('/api/v1/invitations')->assertJsonPath('0.guest.id', $id);
        $this->postJson('/api/v1/logout');
        $this->postJson('/api/v1/links/inspect', compact('token'))->assertJsonPath('guestName', 'Guest');
        $r = $this->postJson('/api/v1/register', [
            'token' => $token,
            'username' => 'guest',
            'name' => 'Member',
            'password' => 'password123',
            'locale' => 'en',
        ])->assertOk()->assertJsonPath('user.playerId', $id);
        $uid = $r->json('user.id');
        $this->postJson('/api/v1/links/inspect', compact('token'))->assertNotFound();
        $this->getJson('/api/v1/admin/users')->assertForbidden();
        $this->postJson('/api/v1/invitations')->assertForbidden();
        $users = '/api/v1/admin/users/';
        $this->flushSession()->actingAs($admin)->patchJson($users.$admin->id, ['active' => false])->assertUnprocessable();
        $this->patchJson($users.$uid, ['role' => 'admin'])
            ->assertForbidden()
            ->assertJsonPath('code', 'password_confirmation_required');
        $this->postJson('/api/v1/me/confirm-password', ['password' => 'password123'])->assertNoContent();
        $this->deleteJson($users.$admin->id)->assertUnprocessable();
        $url = $this->postJson($users.$uid.'/reset-link')->assertOk()->json('url');
        $d = ['password' => 'replacement123', 'token' => explode('#', $url)[1]];
        $this->postJson('/api/v1/password-reset', $d)->assertNoContent();
        $this->postJson('/api/v1/password-reset', $d)->assertNotFound();
        $this->assertTrue(Hash::check($d['password'], User::find($uid)->password));
        $this->patchJson($users.$uid, ['active' => false])->assertOk();
        $this->flushSession()
            ->actingAs(User::find($uid))
            ->getJson('/api/v1/players')
            ->assertForbidden()
            ->assertJsonPath('code', 'account_disabled');
    }

    public function test_admin_invitations_need_confirmation_and_end_with_the_issuers_rights(): void
    {
        [$root, $issuer] = User::factory(2)->create(['role' => 'admin']);
        $confirm = fn (User $u) => $this->flushSession()->actingAs($u)->withSession(['confirmed.user' => $u->id, 'confirmed.time' => time()]);
        $this->actingAs($issuer)->postJson('/api/v1/invitations', ['role' => 'admin'])
            ->assertForbidden()
            ->assertJsonPath('code', 'password_confirmation_required');
        $confirm($issuer);
        $links = [];
        foreach (['admin', 'user'] as $role) {
            $links[$role] = ['token' => explode('#', $this->postJson('/api/v1/invitations', ['role' => $role])->assertOk()->json('url'))[1]];
        }
        $confirm($root);
        $this->patchJson('/api/v1/admin/users/'.$issuer->id, ['role' => 'user'])->assertOk();
        $this->postJson('/api/v1/links/inspect', $links['admin'])->assertNotFound();
        // Members may not invite by default.
        $this->postJson('/api/v1/links/inspect', $links['user'])->assertNotFound();
        $this->putJson('/api/v1/admin/settings', ['membersMayInvite' => true, 'invitationsEnabled' => true, 'automaticBackups' => false, 'backupKeepDays' => 2])->assertOk();
        $this->postJson('/api/v1/links/inspect', $links['user'])->assertOk();
        $this->patchJson('/api/v1/admin/users/'.$issuer->id, ['active' => false])->assertOk();
        $this->postJson('/api/v1/links/inspect', $links['user'])->assertNotFound();
    }

    public function test_updates_are_cached_and_redacted(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));
        config(['dartstats.repository' => 'example/repo', 'dartstats.token' => 'secret-token', 'dartstats.version' => '1.2.0']);
        Http::preventStrayRequests();
        Http::fake([
            '*/releases/latest' => Http::response([
                'tag_name' => 'v1.10.0',
                'published_at' => now()->toISOString(),
                'body' => 'notes secret-token',
                'html_url' => 'https://github.com/example/repo',
            ]),
            '*/runs*' => Http::response(['workflow_runs' => [[
                'status' => 'completed',
                'conclusion' => 'success',
                'html_url' => 'https://github.com/example/repo',
                'created_at' => now()->toISOString(),
            ]]]),
        ]);
        $this->postJson('/api/v1/admin/updates/check')
            ->assertOk()
            ->assertJsonPath('state', 'outdated')
            ->assertJsonPath('workflowRun.status', 'completed')
            ->assertDontSee('secret-token');
        $this->getJson('/api/v1/admin/updates')->assertJsonPath('state', 'outdated');
        Http::assertSentCount(2);
    }

    public function test_member_invites_are_limited_to_own_guests(): void
    {
        [$owner,$other] = User::factory(2)->create();
        $admin = User::factory()->create(['role' => 'admin']);
        $d = ['membersMayInvite' => true, 'invitationsEnabled' => true, 'automaticBackups' => false, 'backupKeepDays' => 2];
        $this->actingAs($admin)->putJson('/api/v1/admin/settings', $d)->assertExactJson($d);
        // Two admins at once: what only one of them has changed stays as the other one left it.
        $this->putJson('/api/v1/admin/settings', ['backupKeepDays' => 90])->assertExactJson(['backupKeepDays' => 90] + $d);
        $this->putJson('/api/v1/admin/settings', ['automaticBackups' => true])->assertExactJson(['backupKeepDays' => 90, 'automaticBackups' => true] + $d);
        $this->putJson('/api/v1/admin/settings', ['backupKeepDays' => null])->assertUnprocessable();
        $this->putJson('/api/v1/admin/settings', $d)->assertExactJson($d);
        $this->getJson('/api/v1/admin/users')->assertJsonCount(3);
        $id = (string) Str::uuid();
        $this->flushSession()->actingAs($owner)->postJson('/api/v1/players', ['name' => 'Guest', 'id' => $id])->assertOk();
        $this->postJson('/api/v1/invitations', ['role' => 'admin'])->assertForbidden();
        $this->postJson('/api/v1/invitations', ['guestPlayerId' => $id, 'expiresInDays' => 1])->assertOk();
        $this->flushSession()->actingAs($other)->postJson('/api/v1/invitations', ['guestPlayerId' => $id])->assertForbidden();
        $this->getJson('/api/v1/invitations')->assertJsonCount(0);
        $this->travel(2)->days();
        $this->artisan('dartstats:prune')->assertSuccessful();
        $this->assertDatabaseCount('invitations', 0);
    }

    public function test_confirmation_expires_and_deleting_account_keeps_guest(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $member = User::factory()->create();
        $p = $member->profile();
        $this->actingAs($admin)->postJson('/api/v1/me/confirm-password', ['password' => 'password123'])->assertNoContent();
        $this->travel(10)->minutes();
        $this->deleteJson('/api/v1/admin/users/'.$member->id)->assertForbidden();
        $this->postJson('/api/v1/me/confirm-password', ['password' => 'password123'])->assertNoContent();
        $this->deleteJson('/api/v1/admin/users/'.$member->id)->assertNoContent();
        $this->assertDatabaseHas('players', ['id' => $p->id, 'user_id' => null]);
    }

    public function test_spa_and_local_release_metadata(): void
    {
        $base = base_path();
        $tmp = sys_get_temp_dir().'/ds-'.Str::random();
        File::ensureDirectoryExists($tmp.'/resources/spa');
        File::ensureDirectoryExists($tmp.'/storage/app/private');
        $this->actingAs(User::factory()->create(['role' => 'admin']));
        try {
            $this->app->setBasePath($tmp);
            $this->get('/score/1')->assertSee('frontend is missing');
            file_put_contents(resource_path('spa/index.html'), '<main>App Shell</main>');
            $res = $this->get('/score/1')->assertOk()->assertSee('App Shell');
            $this->assertStringContainsString('no-cache', $res->headers->get('Cache-Control'));
            file_put_contents(base_path('release.json'), json_encode(['version' => '1.2.3', 'commit' => 'deadbee', 'builtAt' => now()->toISOString()]));
            foreach (range(1, 12) as $n) {
                file_put_contents(storage_path('app/private/deployments.jsonl'), json_encode(['version' => "1.0.$n", 'action' => 'deploy', 'status' => 'success', 'at' => now()->toISOString()])."\n{bad\n", FILE_APPEND);
            }
            Http::fake(['*' => Http::response([], 503)]);
            config(['dartstats.repository' => 'example/repo', 'dartstats.token' => 'testing-key']);
            $this->postJson('/api/v1/admin/updates/check')
                ->assertJsonPath('installed.commit', 'deadbee')
                ->assertJsonPath('reason', 'unreachable')
                ->assertJsonPath('deployments.0.version', '1.0.12')
                ->assertJsonCount(10, 'deployments');
        } finally {
            $this->app->setBasePath($base);
            File::deleteDirectory($tmp);
        }
    }

    public function test_rejects_malformed_settings(): void
    {
        $this->actingAs(User::factory()->create());
        foreach ([
            ['theme' => ''],
            ['preferredDoubles' => ['10']],
            ['preferredDoubles' => [21]],
            ['locale' => ['de']],
            ['consentMode' => false],
            ['statsVisibility' => 'everyone'],
            ['goals' => [['period' => 'week', 'kind' => 'matches']]],
            ['goals' => [['period' => 'year', 'kind' => 'matches', 'target' => 3]]],
            ['goals' => [['period' => 'week', 'kind' => 'matches', 'target' => 0]]],
            ['goals' => [['period' => 'week', 'kind' => 'matches', 'target' => 3], ['period' => 'week', 'kind' => 'matches', 'target' => 5]]],
        ] as $settings) {
            $this->patchJson('/api/v1/me', ['settings' => $settings])
                ->assertUnprocessable()
                ->assertJsonPath('code', 'validation_failed');
        }
    }

    public function test_goals_are_kept_as_a_whole(): void
    {
        $user = User::factory()->create();
        // An account from before there were goals.
        $user->forceFill(['settings' => array_diff_key($user->settings, ['goals' => 0])])->save();
        $this->actingAs($user)->getJson('/api/v1/session')->assertJsonPath('user.settings.goals', []);
        $goals = [['period' => 'week', 'kind' => 'matches', 'target' => 3], ['period' => 'month', 'kind' => 'matches', 'target' => 20]];
        $this->patchJson('/api/v1/me', ['settings' => ['goals' => $goals]])->assertOk()->assertJsonPath('settings.goals', $goals);
        // Databases may keep the keys of an object in another order.
        $this->assertEquals($goals, $this->patchJson('/api/v1/me', ['settings' => ['theme' => 'dark']])->json('settings.goals'));
        // Another device has changed something since this request has read the account.
        DB::table('users')->where('id', $user->id)->update(['settings' => json_encode(['statsVisibility' => 'private'] + $user->fresh()->settings)]);
        $this->patchJson('/api/v1/me', ['settings' => ['locale' => 'en']])->assertJsonPath('settings.statsVisibility', 'private')->assertJsonCount(2, 'settings.goals');
        $this->patchJson('/api/v1/me', ['settings' => ['goals' => []]])->assertJsonPath('settings.goals', []);
    }

    public function test_own_training_programs(): void
    {
        $user = User::factory()->create();
        $user->forceFill(['settings' => array_diff_key($user->settings, ['programs' => 0])])->save();
        $this->actingAs($user)->getJson('/api/v1/session')->assertJsonPath('user.settings.programs', []);
        $once = ['type' => 'first_to', 'legs' => 1, 'sets' => 1];
        $own = ['name' => 'Warm up', 'config' => ['mode' => 'targets', 'targets' => ['D16', 'T19', 'SB'], 'visits' => 20, 'format' => $once]];
        $random = ['name' => 'Finishes', 'config' => ['mode' => 'checkout', 'program' => 'random', 'targets' => [], 'attempts' => 10, 'visits' => 3, 'out' => 'double', 'format' => $once]];
        $save = fn (array ...$programs) => $this->patchJson('/api/v1/me', ['settings' => ['programs' => $programs]]);
        $this->assertEquals([$own, $random], $save($own, $random)->assertOk()->json('settings.programs'));

        // Nothing is kept that could not be played alone.
        $save($own, ['name' => 'warm UP'] + $random)->assertStatus(422);
        $save(['name' => ''] + $own)->assertStatus(422);
        $save(['name' => 'Warm up '] + $own)->assertStatus(422);
        $save(array_replace_recursive($own, ['config' => ['visits' => 101]]))->assertStatus(422);
        $save(array_replace_recursive($own, ['config' => ['targets' => ['M']]]))->assertStatus(422);
        $save(array_replace_recursive($own, ['config' => ['other' => 1]]))->assertStatus(422);
        $save(array_replace_recursive($random, ['config' => ['targets' => [40]]]))->assertStatus(422);
        $save(['name' => 'Killer', 'config' => ['mode' => 'killer', 'lives' => 3, 'numbers' => [], 'format' => $once]])->assertStatus(422);
        $save(...array_map(fn ($i) => ['name' => "P$i"] + $own, range(1, 21)))->assertStatus(422);
        $this->assertCount(2, $user->fresh()->settings['programs']);
        $save()->assertJsonPath('settings.programs', []);
    }

    public function test_csrf_and_production_headers(): void
    {
        $this->app->instance('env', 'production');
        $this->postJson('https://localhost/api/v1/login', [])
            ->assertStatus(419)
            ->assertJsonPath('code', 'csrf_mismatch')
            ->assertHeader('Strict-Transport-Security')
            ->assertHeader('Permissions-Policy');
    }
}

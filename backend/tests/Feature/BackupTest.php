<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Backups;
use App\Services\Tables;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;
use ZipArchive;

class BackupTest extends TestCase
{
    use DatabaseMigrations;

    public function test_round_trip_and_integrity(): void
    {
        $dir = sys_get_temp_dir().'/ds-'.Str::random();
        $old = storage_path();
        $this->app->useStoragePath($dir);
        File::ensureDirectoryExists($dir.'/app/private/uploads');
        File::ensureDirectoryExists($dir.'/framework');
        $this->app->useEnvironmentPath($dir);
        file_put_contents($dir.'/.env', 'TEST=original');
        try {
            $options = ['--username' => 'alice', '--name' => 'Alice', '--password' => 'longpassword'];
            $this->artisan('dartstats:install', $options)->assertSuccessful();
            $this->artisan('dartstats:install', $options)->assertFailed();
            $user = User::first();
            $file = storage_path('app/private/uploads/one.txt');
            file_put_contents($file, 'hello');
            $user->forceFill(['remember_token' => 'old-device'])->save();
            DB::table('invitations')->insert(['kind' => 'password_reset', 'token_hash' => 'x', 'role' => 'admin', 'user_id' => $user->id, 'created_by' => $user->id, 'created_at' => now(), 'expires_at' => now()->addDay()]);
            $match = ['id' => (string) Str::uuid(), 'fingerprint' => '', 'mode' => 'x01', 'context' => 'match', 'config' => '{}', 'side_names' => '[null]', 'side_count' => 1, 'status' => 'live', 'version' => 0, 'revision' => 1, 'lease_epoch' => 1, 'controller_device_id' => 'one', 'created_by' => $user->id, 'summary' => '[]', 'started_at' => now()];
            DB::table('matches')->insert($match + ['tournament_id' => Str::uuid(), 'fixture' => 'r1-1']);
            $this->artisan('dartstats:backup')->assertSuccessful();
            $b = app(Backups::class);
            $name = $b->all()[0]['name'];
            $path = $b->path($name);
            $this->assertSame(0600, fileperms($path) & 0777);
            $zip = $b->open($path);
            $this->assertFalse($zip->locateName('tables/sessions.jsonl'));
            $zip->close();
            $this->actingAs($user)->get('/api/v1/admin/backups/'.$name.'/download')->assertForbidden();
            $this->postJson('/api/v1/me/confirm-password', ['password' => 'longpassword'])->assertNoContent();
            $res = $this->get('/api/v1/admin/backups/'.$name.'/download')->assertOk();
            $zip = $b->open($res->baseResponse->getFile()->getPathname());
            $this->assertFalse($zip->locateName('config/env'));
            $zip->close();
            $bad = $dir.'/tamper.zip';
            copy($path, $bad);
            $zip = new ZipArchive;
            $zip->open($bad);
            $zip->addFromString('tables/users.jsonl', str_replace('alice', 'tampered', $zip->getFromName('tables/users.jsonl')));
            $zip->close();
            DB::table('users')->update(['username' => 'changed']);
            $this->artisan('dartstats:restore', ['file' => $bad, '--force' => true])->assertFailed();
            $this->assertDatabaseHas('users', ['username' => 'changed']);
            copy($path, $bad);
            $zip = new ZipArchive;
            $zip->open($bad);
            $manifest = $b->manifest($zip);
            $manifest['appVersion'] = '999.0.0';
            $zip->addFromString('manifest.json', json_encode($manifest));
            $zip->close();
            $this->artisan('dartstats:restore', ['file' => $bad, '--force' => true])->assertFailed();
            $this->assertCount(1, $b->all());
            $this->assertDatabaseHas('users', ['username' => 'changed']);
            file_put_contents($file, 'changed');
            file_put_contents($dir.'/.env', 'TEST=keep');
            $this->artisan('dartstats:restore', ['file' => $name, '--force' => true])->assertSuccessful();
            $this->assertDatabaseHas('users', ['username' => 'alice']);
            $this->assertDatabaseMissing('users', ['remember_token' => 'old-device']);
            $this->assertDatabaseCount('invitations', 0);
            $this->assertSame('hello', file_get_contents($file));
            $this->assertSame('TEST=keep', file_get_contents($dir.'/.env'));
            $this->assertCount(2, $b->all());
            $this->assertContains('pre-restore', array_column($b->all(), 'reason'));
            // Made after a rollback by a version that does not know all tables. From this version nothing may be missing.
            foreach (['0.0.9' => 'assertSuccessful', $b->manifest($b->open($path))['appVersion'] => 'assertFailed'] as $version => $expected) {
                copy($path, $bad);
                $zip = new ZipArchive;
                $zip->open($bad);
                $manifest = ['appVersion' => $version] + $b->manifest($zip);
                foreach (['tournaments', 'tournament_players', 'equipment', 'match_messages'] as $table) {
                    $zip->deleteName("tables/$table.jsonl");
                    unset($manifest['tables'][$table], $manifest['sha256']["tables/$table.jsonl"]);
                }
                $zip->addFromString('manifest.json', json_encode($manifest));
                $zip->close();
                $this->artisan('dartstats:restore', ['file' => $bad, '--force' => true])->$expected();
            }
            // Its tournament is gone, and no later one with the same id may take it over.
            $this->assertDatabaseHas('matches', ['id' => $match['id'], 'tournament_id' => null, 'fixture' => null]);
            $this->assertDatabaseHas('users', ['username' => 'alice']);
            // Only what came later may be missing in a backup from before it.
            foreach (['equipment' => 'assertSuccessful', 'match_events' => 'assertFailed'] as $table => $expected) {
                copy($path, $bad);
                $zip = new ZipArchive;
                $zip->open($bad);
                $manifest = ['appVersion' => '0.0.9', 'lastMigration' => '2027_01_05_000000_add_remote_matches'] + $b->manifest($zip);
                $rows = array_filter(explode("\n", $zip->getFromName('tables/migrations.jsonl')), fn ($row) => $row !== '' && ! preg_match('/add_(equipment|rematches|invitations)|confirm_always/', $row));
                $migrations = implode("\n", $rows)."\n";
                // One of an update that was interrupted stays: the version of the backup does not know it.
                $matches = preg_replace('/,"rematch_of":null|,"(waiting|demo)":(false|0)/', '', $zip->getFromName('tables/matches.jsonl'), -1, $changed);
                $this->assertGreaterThan(0, $changed);
                foreach (['migrations' => $migrations, 'matches' => $matches] as $changed => $content) {
                    $zip->addFromString("tables/$changed.jsonl", $content);
                    $manifest['sha256']["tables/$changed.jsonl"] = hash('sha256', $content);
                }
                $manifest['tables']['migrations'] = count($rows);
                foreach (array_unique(['equipment', 'match_messages', $table]) as $gone) {
                    $zip->deleteName("tables/$gone.jsonl");
                    unset($manifest['tables'][$gone], $manifest['sha256']["tables/$gone.jsonl"]);
                }
                $zip->addFromString('manifest.json', json_encode($manifest));
                $zip->close();
                $this->artisan('dartstats:restore', ['file' => $bad, '--force' => true])->$expected();
            }
            // Repeated after an interruption, the migration adds only what is missing.
            Schema::table('tournament_players', fn ($t) => $t->dropIndex(['player_id']));
            DB::table('migrations')->where('migration', 'like', '%add_tournaments')->delete();
            $this->artisan('migrate', ['--force' => true])->assertSuccessful();
            $this->assertTrue(Schema::hasIndex('tournament_players', ['player_id']));
            $this->assertCount(1, Schema::getForeignKeys('tournament_players'));
            Schema::table('match_messages', fn ($t) => $t->dropUnique(['match_id', 'message_id']));
            Schema::table('matches', fn ($t) => $t->dropColumn('waiting'));
            DB::table('migrations')->where('migration', 'like', '%add_invitations%')->delete();
            $this->artisan('migrate', ['--force' => true])->assertSuccessful();
            $this->assertTrue(Schema::hasIndex('match_messages', ['match_id', 'message_id'], 'unique') && Schema::hasColumn('matches', 'waiting'));
            // The same for the marks. Confirming visits becomes the rule once, for everybody.
            $user->forceFill(['settings' => ['confirmVisits' => 'off', 'theme' => 'dark']])->save();
            Schema::table('tournaments', fn ($t) => $t->dropIndex(['demo']));
            DB::table('migrations')->where('migration', 'like', '%confirm_always%')->delete();
            $this->artisan('migrate', ['--force' => true])->assertSuccessful();
            $this->assertTrue(Schema::hasIndex('tournaments', ['demo']));
            $this->assertEquals(['confirmVisits' => 'always', 'theme' => 'dark'], $user->refresh()->settings);
            // An older version drops the tables it knows when it restores a backup. Nothing may hold on to them.
            $this->assertSame([], Schema::getForeignKeys('match_messages'));
            // A version that knew them has to have saved them.
            config(['dartstats.version' => '0.9.0']);
            foreach (['0.6.0' => 'assertSuccessful', '0.7.0' => 'assertFailed'] as $version => $expected) {
                copy($path, $bad);
                $zip = new ZipArchive;
                $zip->open($bad);
                $manifest = ['appVersion' => $version] + $b->manifest($zip);
                foreach (['tournaments', 'tournament_players', 'equipment', 'match_messages'] as $table) {
                    $zip->deleteName("tables/$table.jsonl");
                    unset($manifest['tables'][$table], $manifest['sha256']["tables/$table.jsonl"]);
                }
                $zip->addFromString('manifest.json', json_encode($manifest));
                $zip->close();
                $this->artisan('dartstats:restore', ['file' => $bad, '--force' => true])->$expected();
            }
            config(['dartstats.version' => '0.1.0']);
            // Left over from before a rollback that has also taken back the record: not part of the data.
            DB::table('migrations')->where('migration', '>=', '2027_01_06')->delete();
            $this->assertArrayNotHasKey('equipment', $b->manifest($b->open($b->path($b->create('manual')['name'])))['tables']);
            $this->artisan('migrate', ['--force' => true])->assertSuccessful();
            // Rows that cannot be loaded: the data from before comes back.
            copy($path, $bad);
            $zip = new ZipArchive;
            $zip->open($bad);
            $manifest = $b->manifest($zip);
            $users = str_replace('"username"', '"no_such_column"', $zip->getFromName('tables/users.jsonl'));
            $manifest['sha256']['tables/users.jsonl'] = hash('sha256', $users);
            $zip->addFromString('tables/users.jsonl', $users);
            $zip->addFromString('manifest.json', json_encode($manifest));
            $zip->close();
            $this->artisan('dartstats:restore', ['file' => $bad, '--force' => true])->assertFailed();
            $this->assertFalse(app()->isDownForMaintenance());
            $this->assertDatabaseHas('users', ['username' => 'alice']);
            $this->artisan('dartstats:restore', ['file' => $path, '--force' => true])->assertSuccessful();
            $this->assertDatabaseHas('users', ['username' => 'alice']);

            // Copies of files from elsewhere are only kept as long as they are needed.
            $this->assertCount(8, $b->all());
            $this->travel(31)->days();
            $this->artisan('dartstats:prune')->assertSuccessful();
            $this->assertCount(3, $b->all());
            $this->assertFalse(app()->isDownForMaintenance());
            $this->artisan('migrate:rollback', ['--force' => true])->assertSuccessful();
            $this->assertFalse(Schema::hasTable('users'));
            $this->artisan('migrate', ['--force' => true])->assertSuccessful();
            $this->assertTrue(Schema::hasTable('matches'));

            // Interrupted before the record was written: our own leftovers are replaced.
            $record = fn () => DB::table('migrations')->where('migration', 'like', '%dartstats_tables');
            Tables::claim();
            $record()->delete();
            $this->artisan('dartstats:tables')->assertSuccessful();
            $this->assertSame(1, $record()->count());
            // The same tables without the note count as foreign and stay, also with a doubled record.
            $doubled = DB::table('migrations')->insertGetId(['migration' => '0001_01_01_000000_create_users_table', 'batch' => 1]);
            $row = (array) $record()->first();
            $record()->delete();
            $this->artisan('dartstats:tables')->assertFailed();
            $this->assertTrue(Schema::hasTable('matches'));
            // The clean-up after the test needs the true record.
            DB::table('migrations')->delete($doubled);
            DB::table('migrations')->insert($row);
        } finally {
            $this->app->useStoragePath($old);
            File::deleteDirectory($dir);
        }
    }
}

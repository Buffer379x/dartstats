<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Backups;
use App\Services\Restore;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Tests\TestCase;
use ZipArchive;

/** Restoring from within the app. What a backup holds is tested in BackupTest. */
final class RestoreTest extends TestCase
{
    use DatabaseMigrations;

    private string $shared;

    private string $storage;

    protected function setUp(): void
    {
        parent::setUp();
        $this->storage = storage_path();
        $this->shared = sys_get_temp_dir().'/ds-'.Str::random().'/shared';
        File::ensureDirectoryExists($this->shared.'/storage/app/private/uploads');
        File::ensureDirectoryExists($this->shared.'/storage/framework');
        $this->app->useStoragePath($this->shared.'/storage');
        // Every request does one piece only, as if its time was up.
        $this->app->bind(Restore::class, fn () => new Restore(app(Backups::class), 0));
        $this->artisan('dartstats:install', ['--username' => 'alice', '--name' => 'Alice', '--password' => 'longpassword'])->assertSuccessful();
        $guests = array_map(fn ($i) => ['id' => (string) Str::uuid(), 'name' => "Gast $i", 'created_by' => 1], range(1, 1100));
        // Merged into one that comes later in the file.
        array_multisort(array_column($guests, 'id'), $guests);
        foreach (array_chunk($guests, 100) as $chunk) {
            DB::table('players')->insert($chunk);
        }
        DB::table('players')->where('id', $guests[0]['id'])->update(['merged_into_id' => $guests[1099]['id']]);
        $this->actingAs(User::first());
    }

    protected function tearDown(): void
    {
        $this->app->useStoragePath($this->storage);
        File::deleteDirectory(dirname($this->shared));
        parent::tearDown();
    }

    private function confirm(): void
    {
        $this->postJson('/api/v1/me/confirm-password', ['password' => 'longpassword'])->assertNoContent();
    }

    private function code(): string
    {
        $file = $this->postJson('/api/v1/admin/restore-code')->assertOk()->json('file');
        $this->assertSame(basename(dirname($this->shared)).'/shared/restore-code.txt', $file);
        $this->assertSame(0600, fileperms($this->shared.'/restore-code.txt') & 0777);

        return trim(file_get_contents($this->shared.'/restore-code.txt'));
    }

    /** Visits until the app is there again. */
    private function visits(): int
    {
        for ($i = 0; $i < 60; $i++) {
            if ($this->getJson('/api/v1/health')->status() === 200) {
                return $i;
            }
        }
        $this->fail('Still restoring.');
    }

    private function last(): array
    {
        return $this->actingAs(User::first())->getJson('/api/v1/admin/restore')->assertOk()->json();
    }

    public function test_every_visit_does_a_part_of_it(): void
    {
        $name = app(Backups::class)->create('manual')['name'];
        $this->getJson('/api/v1/admin/restore')->assertNoContent();
        DB::table('players')->where('name', 'like', 'Gast 5%')->whereNull('merged_into_id')->whereNotIn('id', DB::table('players')->whereNotNull('merged_into_id')->pluck('merged_into_id'))->delete();
        DB::table('players')->update(['name' => 'changed']);

        // Neither the account alone nor the password opens it.
        $this->postJson('/api/v1/admin/restore-code')->assertForbidden();
        $this->postJson("/api/v1/admin/backups/$name/restore", ['code' => 'x'])->assertForbidden();
        $this->confirm();
        $this->postJson("/api/v1/admin/backups/$name/restore", ['code' => ''])->assertUnprocessable();
        $this->postJson("/api/v1/admin/backups/$name/restore", ['code' => 'AAAA-AAAA-AAAA-AAAA'])->assertUnprocessable()->assertJsonPath('code', 'restore_code_wrong');
        $code = $this->code();
        $this->assertSame($code, $this->code());
        $this->postJson("/api/v1/admin/backups/$name/restore", ['code' => 'AAAA-AAAA-AAAA-AAAA'])->assertUnprocessable();
        $this->postJson("/api/v1/admin/backups/$name/restore", ['code' => ' '.strtolower($code)])->assertStatus(202);
        $this->assertFileDoesNotExist($this->shared.'/restore-code.txt');

        // Nobody gets in meanwhile, whatever they ask for.
        $this->getJson('/api/v1/session')->assertStatus(503)->assertJsonPath('code', 'maintenance')->assertHeader('Retry-After');
        $this->get('/')->assertStatus(503);
        // Two visits: saved and emptied. What follows are the pieces.
        $state = file_get_contents($this->shared.'/storage/app/private/restore.json');
        $this->assertGreaterThan(5, $this->visits());
        $this->assertStringContainsString('"step":"load"', $state);

        $this->assertSame(1101, DB::table('players')->count());
        $this->assertSame(0, DB::table('players')->where('name', 'changed')->count());
        $this->assertSame(1, DB::table('players')->whereNotNull('merged_into_id')->count());
        $this->assertSame(0, DB::table('settings')->where('key', 'restore')->count());
        $this->assertFalse(app()->isDownForMaintenance());
        $this->assertSame([$name, 'restored'], [$this->last()['name'], $this->last()['result']]);
        $this->assertSame(['manual', 'pre-restore'], collect(app(Backups::class)->all())->pluck('reason')->sort()->values()->all());
    }

    public function test_the_data_from_before_comes_back(): void
    {
        $b = app(Backups::class);
        $good = $b->create('manual')['name'];
        // Passes every check, but its rows do not fit into the table.
        $bad = '20200101-000000-bad.zip';
        copy($b->path($good), dirname($b->path($good)).'/'.$bad);
        $zip = new ZipArchive;
        $zip->open($b->path($bad));
        $manifest = $b->manifest($zip);
        $users = str_replace('"username"', '"no_such_column"', $zip->getFromName('tables/users.jsonl'));
        $manifest['sha256']['tables/users.jsonl'] = hash('sha256', $users);
        $zip->addFromString('tables/users.jsonl', $users);
        $zip->addFromString('manifest.json', json_encode($manifest));
        $zip->close();
        $broken = '20200101-000000-broken.zip';
        file_put_contents(dirname($b->path($good)).'/'.$broken, 'no archive');
        DB::table('players')->where('user_id', 1)->update(['name' => 'Alicia']);
        $this->confirm();

        // Found out before anything was changed.
        $this->postJson("/api/v1/admin/backups/$broken/restore", ['code' => $this->code()])->assertUnprocessable()->assertJsonPath('code', 'backup_invalid');
        $this->getJson('/api/v1/health')->assertOk();

        $this->postJson("/api/v1/admin/backups/$bad/restore", ['code' => $this->code()])->assertStatus(202);
        $this->visits();
        $this->assertSame('Alicia', DB::table('players')->where('user_id', 1)->value('name'));
        $this->assertSame(1101, DB::table('players')->count());
        $this->assertSame([$bad, 'returned'], [$this->last()['name'], $this->last()['result']]);
    }

    public function test_an_interruption_is_repaired_by_the_next_visit(): void
    {
        $name = app(Backups::class)->create('manual')['name'];
        $this->confirm();
        $this->postJson("/api/v1/admin/backups/$name/restore", ['code' => $this->code()])->assertStatus(202);
        $file = $this->shared.'/storage/app/private/restore.json';
        $seen = [];
        // After each step once more the same one: what it did was done, but nobody noted it.
        for ($i = 0; $i < 80 && is_file($file); $i++) {
            $before = file_get_contents($file);
            $step = json_decode($before, true)['step'];
            $this->getJson('/api/v1/health')->assertStatus(503);
            if ($step !== 'save' && ($seen[$step] ?? 0) < 1) {
                $seen[$step] = 1;
                file_put_contents($file, $before);
            }
        }
        $this->assertSame(['schema', 'load', 'finish'], array_keys($seen));
        $this->assertSame(1101, DB::table('players')->count());
        $this->assertSame('restored', $this->last()['result']);

        // Killed again and again before anything was changed: everything stays as it was.
        $this->confirm();
        $this->postJson("/api/v1/admin/backups/$name/restore", ['code' => $this->code()])->assertStatus(202);
        file_put_contents($file, json_encode(['attempts' => 3] + json_decode(file_get_contents($file), true)));
        $this->assertSame(1, $this->visits());
        $this->assertSame('failed', $this->last()['result']);
    }
}

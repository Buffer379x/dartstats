<?php

namespace App\Services;

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use ZipArchive;

final class Restore
{
    /** Newer than the first version, by the migration they came with. An older version that runs after a rollback does not save them. */
    private const ADDED = [
        '2027_01_04_000000_add_tournaments' => ['tournaments', 'tournament_players'],
        '2027_01_06_000000_add_equipment' => ['equipment'],
    ];

    public function __construct(private Backups $backups) {}

    /**
     * @param  array<mixed>  $m
     * @param  array<mixed>  $migrations
     */
    private function verify(ZipArchive $zip, array $m, array $migrations): void
    {
        Backups::check($m['formatVersion'] === 1
            && isset($migrations[$m['lastMigration']])
            && version_compare(ltrim($m['appVersion'], 'v'), ltrim(UpdateStatus::installed()['version'], 'v'), '<='));
        $tables = $m['tables'];
        Backups::check(! array_diff(array_keys($tables), Backups::stored()) && isset($tables['migrations'],$tables['users']));
        $there = array_values(array_filter(self::ADDED, fn ($migration) => $migration <= $m['lastMigration'], ARRAY_FILTER_USE_KEY));
        $later = array_diff(array_merge(...array_values(self::ADDED)), array_merge([], ...$there));
        $missing = array_values(array_diff(Backups::stored(), $later, array_keys($tables)));
        // Each version knows all that came before it, so only the newest ones can be missing.
        $unknown = array_map(fn ($i) => array_merge(...array_slice($there, $i)), array_keys($there));
        Backups::check(! $missing || (in_array($missing, $unknown, true) && $m['appVersion'] !== UpdateStatus::installed()['version']));
        $files = $m['sha256'];
        Backups::check(count($files) + 1 === $zip->numFiles);
        foreach ($tables as $table => $count) {
            Backups::check(isset($files["tables/$table.jsonl"]) && is_int($count));
        }
        foreach ($files as $key => $digest) {
            $isTable = preg_match('#^tables/([a-z_]+)\.jsonl$#D', $key, $match);
            $upload = str_starts_with($key, 'files/')
                && ! str_contains($key, '\\')
                && ! array_intersect(explode('/', $key), ['.', '..', '']);
            Backups::check($key === 'config/env' || ($isTable && isset($tables[$match[1]])) || $upload);
            $fp = $zip->getStream($key);
            Backups::check(is_resource($fp));
            $hash = hash_init('sha256');
            if ($isTable) {
                $lastMigration = '';
                $n = 0;
                while (($line = fgets($fp)) !== false) {
                    hash_update($hash, $line);
                    $row = json_decode($line, true, 64, JSON_THROW_ON_ERROR);
                    Backups::check(is_array($row) && ! array_is_list($row));
                    if ($match[1] === 'migrations') {
                        Backups::check(isset($migrations[$row['migration']]));
                        $lastMigration = max($lastMigration, $row['migration']);
                    }
                    $n++;
                }
                Backups::check($match[1] !== 'migrations' || $lastMigration === $m['lastMigration']);
                Backups::check($n === $tables[$match[1]]);
            } else {
                hash_update_stream($hash, $fp);
            }
            fclose($fp);
            Backups::check(hash_equals($digest, hash_final($hash)));
        }
    }

    private function load(ZipArchive $zip, string $table): void
    {
        $stream = $zip->getStream("tables/$table.jsonl");
        $rows = [];
        while (($line = fgets($stream)) !== false) {
            $row = json_decode($line, true, 64, JSON_THROW_ON_ERROR);
            // A merged guest can sort before its target UUID. Resolve links in a second pass.
            if ($table === 'players') {
                $row['merged_into_id'] = null;
            }
            $rows[] = $row;
            if (count($rows) === 32) {
                DB::table($table)->insert($rows);
                $rows = [];
            }
        }
        if ($rows) {
            DB::table($table)->insert($rows);
        }
        fclose($stream);
        if ($table === 'players') {
            $stream = $zip->getStream('tables/players.jsonl');
            while (($line = fgets($stream)) !== false) {
                $row = json_decode($line, true, 64, JSON_THROW_ON_ERROR);
                if ($row['merged_into_id']) {
                    DB::table('players')->where('id', $row['id'])->update(['merged_into_id' => $row['merged_into_id']]);
                }
            }
            fclose($stream);
        }
    }

    public function run(string $file): bool
    {
        $zip = $this->backups->open(is_file($file) ? $file : $this->backups->path($file));
        $m = $this->backups->manifest($zip);
        $migrator = app('migrator');
        $files = $migrator->getMigrationFiles(database_path('migrations'));
        $this->verify($zip, $m, $files);
        Tables::claim();
        $this->backups->create('pre-restore');
        $root = storage_path('app/private/uploads');
        $stage = $root.'-'.Str::random(12);
        mkdir($stage, 0700);
        try {
            foreach ($m['sha256'] as $key => $hash) {
                if (! str_starts_with($key, 'files/')) {
                    continue;
                }
                $dest = $stage.'/'.substr($key, 6);
                File::ensureDirectoryExists(dirname($dest), 0700);
                $source = $zip->getStream($key);
                file_put_contents($dest, $source);
                fclose($source);
                chmod($dest, 0600);
                Backups::check(hash_file('sha256', $dest) === $hash);
            }
            Backups::check(Artisan::call('down') === 0);
            // Not in a finally block: after a failure the data is incomplete and the app must stay closed.
            Tables::drop();
            $migrator->getRepository()->createRepository();
            $migrator->run(array_slice($files, 0, array_search($m['lastMigration'], array_keys($files), true) + 1));
            DB::transaction(function () use ($zip, $m) {
                foreach (Backups::stored() as $table) {
                    if ($table !== 'migrations' && isset($m['tables'][$table])) {
                        $this->load($zip, $table);
                    }
                }
                if (! isset($m['tables']['tournaments']) && Schema::hasColumn('matches', 'tournament_id')) {
                    DB::table('matches')->whereNotNull('tournament_id')->update(['tournament_id' => null, 'fixture' => null]);
                }
                // Signed-out devices and used links must not come back to life.
                DB::table('users')->update(['remember_token' => null]);
                DB::table('invitations')->whereNull('used_at')->delete();
            });
            $migrator->run(array_values($files));
            Tables::release();
            if (is_dir($root)) {
                Backups::check(rename($root, $stage.'-old'));
            }
            Backups::check(rename($stage, $root));
            if (is_dir($stage.'-old')) {
                File::deleteDirectory($stage.'-old');
            }
            Artisan::call('up');
        } finally {
            if (is_dir($stage)) {
                File::deleteDirectory($stage);
            }
            $zip->close();
        }

        return isset($m['sha256']['config/env']);
    }
}

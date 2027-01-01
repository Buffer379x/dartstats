<?php

namespace App\Services;

use App\Http\ApiError;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Throwable;
use ZipArchive;

final class Restore
{
    /** @param  float  $seconds  How long one request works on it. */
    public function __construct(private Backups $backups, private float $seconds = 8) {}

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
        $missing = array_diff(Backups::storedAt($m['lastMigration']), array_keys($tables));
        Backups::check(! array_diff($missing, Backups::unknownTo($m['appVersion'])) && (! $missing || $m['appVersion'] !== UpdateStatus::installed()['version']));
        $files = $m['sha256'];
        Backups::check(count($files) + 1 === $zip->numFiles);
        foreach ($tables as $table => $count) {
            Backups::check(isset($files["tables/$table.jsonl"]) && is_int($count));
        }
        $admins = 0;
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
                    $admins += (int) ($match[1] === 'users' && ($row['role'] ?? null) === 'admin' && ($row['is_active'] ?? false));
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
        // Nobody could sign in after that, and nobody could restore another one.
        Backups::check($admins > 0);
    }

    /** Rows of one transaction. What was loaded is noted in the same one, so that no row is missing or there twice. */
    private const ROWS = 512;

    /** Fewer rows if they are long: matches contain the darts of a ghost. */
    private const BYTES = 2_000_000;

    /** In the settings as long as the data is incomplete. */
    private const PROGRESS = 'restore';

    private const DONE = 'done';

    /**
     * @return array<mixed>
     */
    private function verified(ZipArchive $zip): array
    {
        $m = $this->backups->manifest($zip);
        $this->verify($zip, $m, app('migrator')->getMigrationFiles(database_path('migrations')));

        return $m;
    }

    /** @return bool Whether it contains a copy of the .env. */
    public function run(string $file): bool
    {
        $lock = self::alone();
        Backups::check($lock !== null);
        $path = is_file($file) ? $file : $this->backups->path($file);
        $zip = $this->backups->open($path);
        $m = $this->verified($zip);
        Tables::claim();
        // What an interrupted restore has left is no state to come back to. The one from before it is still there.
        if (Tables::complete() && DB::table('users')->exists() && DB::table('settings')->where('key', self::PROGRESS)->doesntExist()) {
            $this->backups->create('pre-restore');
        }
        Backups::check(Artisan::call('down') === 0);
        // Not in a finally block: after a failure the data is incomplete and the app must stay closed.
        $this->schema($m);
        while (! $this->load($zip, $m, INF));
        $this->finish($zip, $m);
        $zip->close();
        if (self::pending()) {
            // It was begun in the app and did not get to its end there.
            $this->end(['file' => basename($path)], 'restored');
        }
        fclose($lock);

        return isset($m['sha256']['config/env']);
    }

    // ---- Steps. Each of them can be repeated after an interruption. -------------------------------

    /**
     * Empty tables like in the version the backup is from.
     *
     * @param  array<mixed>  $m
     */
    private function schema(array $m): void
    {
        $migrator = app('migrator');
        $files = $migrator->getMigrationFiles(database_path('migrations'));
        Tables::drop();
        $migrator->getRepository()->createRepository();
        $migrator->run(array_slice($files, 0, array_search($m['lastMigration'], array_keys($files), true) + 1));
        DB::table('settings')->insert(['key' => self::PROGRESS, 'value' => '{}']);
    }

    /**
     * Goes on where the last call has stopped. True when everything is there.
     *
     * @param  array<mixed>  $m
     */
    private function load(ZipArchive $zip, array $m, float $until): bool
    {
        $progress = json_decode(DB::table('settings')->where('key', self::PROGRESS)->value('value'), true);
        // Not what an older version had left over from before a rollback. Merged guests can come before the one they belong to, so the links between them come last.
        foreach ([...array_diff(Backups::storedAt($m['lastMigration']), ['migrations']), 'links'] as $step) {
            $table = $step === 'links' ? 'players' : $step;
            if (! isset($m['tables'][$table]) || ($progress[$step] ?? 0) === self::DONE) {
                continue;
            }
            $stream = $zip->getStream("tables/$table.jsonl");
            Backups::check(is_resource($stream));
            for ($skip = $progress[$step] ?? 0; $skip > 0; $skip--) {
                fgets($stream);
            }
            do {
                [$rows, $bytes, $line] = [[], 0, ''];
                while (count($rows) < self::ROWS && $bytes < self::BYTES && ($line = fgets($stream)) !== false) {
                    $rows[] = json_decode($line, true, 64, JSON_THROW_ON_ERROR);
                    $bytes += strlen($line);
                }
                $more = $line !== false;
                $progress[$step] = $more ? ($progress[$step] ?? 0) + count($rows) : self::DONE;
                DB::transaction(function () use ($step, $table, $rows, $progress) {
                    $this->store($step, $table, $rows);
                    DB::table('settings')->where('key', self::PROGRESS)->update(['value' => json_encode($progress)]);
                });
                $late = microtime(true) > $until;
            } while ($more && ! $late);
            fclose($stream);
            if ($late) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     */
    private function store(string $step, string $table, array $rows): void
    {
        if ($step === 'links') {
            foreach ($rows as $row) {
                if ($row['merged_into_id']) {
                    DB::table($table)->where('id', $row['id'])->update(['merged_into_id' => $row['merged_into_id']]);
                }
            }

            return;
        }
        if ($table === 'players') {
            $rows = array_map(fn ($row) => ['merged_into_id' => null] + $row, $rows);
        }
        foreach (array_chunk($rows, 32) as $chunk) {
            DB::table($table)->insert($chunk);
        }
    }

    /**
     * @param  array<mixed>  $m
     */
    private function finish(ZipArchive $zip, array $m): void
    {
        $this->uploads($zip, $m);
        DB::transaction(function () use ($m) {
            if (! isset($m['tables']['tournaments']) && Schema::hasColumn('matches', 'tournament_id')) {
                DB::table('matches')->whereNotNull('tournament_id')->update(['tournament_id' => null, 'fixture' => null]);
            }
            // Signed-out devices and used links must not come back to life.
            DB::table('users')->update(['remember_token' => null]);
            DB::table('invitations')->whereNull('used_at')->delete();
        });
        $migrator = app('migrator');
        $migrator->run(array_values($migrator->getMigrationFiles(database_path('migrations'))));
        DB::table('settings')->where('key', self::PROGRESS)->delete();
        Tables::release();
        Backups::check(Artisan::call('up') === 0);
    }

    /**
     * @param  array<mixed>  $m
     */
    private function uploads(ZipArchive $zip, array $m): void
    {
        $root = storage_path('app/private/uploads');
        [$stage, $old] = [$root.'-new', $root.'-old'];
        File::deleteDirectory($stage);
        Backups::check(mkdir($stage, 0700));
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
        if (is_dir($root)) {
            File::deleteDirectory($old);
            Backups::check(rename($root, $old));
        }
        Backups::check(rename($stage, $root));
        File::deleteDirectory($old);
    }

    // ---- From within the app ------------------------------------------------------------------------
    // A request may end after a few minutes at the latest, and nobody is signed in any more once the
    // tables are empty. So the steps are noted in a file, and every request that comes in meanwhile does
    // a part of the work (App\Http\Restoring). If it does not work out, the data from before comes back.

    // Coming back is tried again and again: what stands in the way, like a database that cannot be reached,
    // passes at some time, and nobody should need more than the browser then.

    private const ATTEMPTS = 3;

    /** Seconds between attempts to come back once the first ones have failed. */
    private const PAUSE = 60;

    /** @return resource|null Nobody else works on a restore as long as this is open. */
    private static function alone()
    {
        $lock = fopen(self::file('restore.lock'), 'c');

        return $lock && flock($lock, LOCK_EX | LOCK_NB) ? $lock : null;
    }

    private static function file(string $name): string
    {
        return storage_path("app/private/$name");
    }

    public static function pending(): bool
    {
        return is_file(self::file('restore.json'));
    }

    /**
     * @param  array<string, mixed>|null  $state
     */
    private static function note(?array $state): void
    {
        $file = self::file('restore.json');
        if ($state === null) {
            unlink($file);

            return;
        }
        $json = json_encode($state, JSON_THROW_ON_ERROR);
        Backups::check(file_put_contents($file.'.new', $json) === strlen($json) && rename($file.'.new', $file));
    }

    /** Checks the backup completely. Nothing has changed if this throws. */
    public function begin(string $name): void
    {
        $lock = self::alone();
        clearstatcache();
        ApiError::ensure($lock !== null && ! self::pending(), 'update_running', 409);
        $path = $this->backups->path($name);
        $switch = ReleaseSwitch::of(base_path());
        // Neither an update nor dartstats-deploy in the meantime.
        ApiError::ensure($switch === null || ($switch->lock() && ! $switch->pending() && $switch->claim()), 'update_running', 409);
        try {
            // First this, then the check: whatever happens to the file later is noticed.
            $hash = hash_file('sha256', $path);
            $zip = $this->backups->open($path);
            $this->verified($zip);
            $zip->close();
            Tables::claim();
        } catch (Throwable $e) {
            report($e);
            $switch?->unlock();
            throw new ApiError('backup_invalid');
        }
        self::note(['file' => $name, 'hash' => $hash, 'safety' => null, 'step' => 'save', 'attempts' => 0, 'rounds' => 0, 'tried' => 0, 'returning' => false]);
        fclose($lock);
    }

    /** One part of the work. Only one request at a time does it, the others have nothing to do. */
    public function proceed(): void
    {
        $lock = self::alone();
        if (! $lock) {
            return;
        }
        clearstatcache();
        $state = self::pending() ? json_decode((string) file_get_contents(self::file('restore.json')), true) : null;
        if (is_array($state)) {
            ignore_user_abort(true);
            @set_time_limit(300);
            try {
                $often = $state['attempts'] >= self::ATTEMPTS || ($state['attempts'] > 0 && $state['rounds'] > 0 && $state['step'] === 'finish');
                if ($often && ! $state['returning']) {
                    $this->giveUp($state);
                } elseif (! $often || $state['tried'] <= time() - self::PAUSE) {
                    self::note(['attempts' => $state['attempts'] + 1, 'tried' => time()] + $state);
                    $this->step($state);
                }
            } catch (Throwable $e) {
                // The next visit tries it again.
                report($e);
            }
        }
        fclose($lock);
    }

    /**
     * @param  array<string, mixed>  $state
     */
    private function step(array $state): void
    {
        $next = fn (string $step, array $change = []) => self::note($change + ['step' => $step, 'attempts' => 0] + $state);
        if ($state['step'] === 'save') {
            // Requests that began before would still write into the old data.
            ReleaseSwitch::drain();
            Backups::check(Artisan::call('down', ['--retry' => 5]) === 0);
            $safety = $this->backups->create('pre-restore')['name'];
            $next('check', ['safety' => ['file' => $safety, 'hash' => hash_file('sha256', $this->backups->path($safety))]]);

            return;
        }
        if ($state['step'] === 'check') {
            // The last moment to find out that there would be no way back.
            $zip = $this->open($state['safety']);
            $this->verified($zip);
            $zip->close();
            $next('schema');

            return;
        }
        if ($state['step'] === 'finish' && $state['attempts'] > 0) {
            // MySQL keeps the finished parts of a migration that was interrupted, and it cannot run twice.
            $next('schema', ['rounds' => $state['rounds'] + 1]);

            return;
        }
        $zip = $this->open($state);
        $m = $this->backups->manifest($zip);
        if ($state['step'] === 'schema') {
            $this->schema($m);
            $next('load');
        } elseif ($state['step'] === 'load') {
            $next($this->load($zip, $m, microtime(true) + $this->seconds) ? 'finish' : 'load');
        } else {
            $this->finish($zip, $m);
            $this->end($state, $state['returning'] ? 'returned' : 'restored');
        }
        $zip->close();
    }

    /**
     * Only the file that was checked.
     *
     * @param  array<string, mixed>  $of
     */
    private function open(array $of): ZipArchive
    {
        $path = $this->backups->path($of['file']);
        Backups::check(hash_equals($of['hash'], (string) hash_file('sha256', $path)));

        return $this->backups->open($path);
    }

    /**
     * @param  array<string, mixed>  $state
     */
    private function giveUp(array $state): void
    {
        if (in_array($state['step'], ['save', 'check'], true)) {
            // Nothing has changed yet.
            Backups::check(Artisan::call('up') === 0);
            Tables::release();
            $this->end($state, 'failed');
        } else {
            self::note($state['safety'] + ['wanted' => $state['file'], 'step' => 'schema', 'attempts' => 0, 'rounds' => 0, 'returning' => true] + $state);
        }
    }

    /**
     * @param  array<string, mixed>  $state
     */
    private function end(array $state, string $result): void
    {
        file_put_contents(self::file('restored.json'), json_encode(['name' => $state['wanted'] ?? $state['file'], 'result' => $result, 'at' => now()->toISOString()]));
        self::note(null);
        // Also lets go of what keeps dartstats-deploy out.
        $switch = ReleaseSwitch::of(base_path());
        if ($switch?->lock()) {
            $switch->unlock();
        }
    }

    /**
     * How the last one from within the app has ended.
     *
     * @return array{name: string, result: string, at: string}|null
     */
    public static function last(): ?array
    {
        $file = self::file('restored.json');
        $last = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;

        return is_array($last) ? $last : null;
    }

    // ---- The code -----------------------------------------------------------------------------------
    // Whoever has taken over the account of an admin must not be able to replace the data. So it takes
    // somebody who can read a file on the webspace, like with the installer.

    private static function codeFile(): string
    {
        // shared/ in an installation: storage is a link into it.
        return dirname((string) realpath(storage_path())).'/restore-code.txt';
    }

    /** Puts a code there unless there is a fresh one. Says where, seen from the folder of the installation. */
    public static function offerCode(): string
    {
        $file = self::codeFile();
        if (! is_file($file) || filemtime($file) < time() - 3600) {
            $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            $code = implode('-', str_split(implode('', array_map(fn () => $alphabet[random_int(0, 31)], range(1, 16))), 4));
            $mask = umask(077);
            $written = @file_put_contents($file.'.new', $code."\n");
            umask($mask);
            // All of it or nothing: a part of the code would be easy to guess.
            ApiError::ensure($written === strlen($code) + 1 && @rename($file.'.new', $file), 'restore_code_failed', 422);
        }

        return implode('/', array_slice(explode('/', $file), -3));
    }

    public static function useCode(string $code): void
    {
        $file = self::codeFile();
        $known = is_file($file) && filemtime($file) >= time() - 3600 ? trim((string) file_get_contents($file)) : '';
        ApiError::ensure(preg_match('/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/D', $known) === 1 && hash_equals($known, strtoupper(trim($code))), 'restore_code_wrong');
    }

    public static function dropCode(): void
    {
        @unlink(self::codeFile());
    }
}

<?php

namespace App\Services;

use App\Http\Input;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\Finder\Finder;
use ZipArchive;

final class Backups
{
    public const TABLES = [
        'migrations',
        'users',
        'sessions',
        'cache',
        'cache_locks',
        'players',
        'player_claims',
        'invitations',
        'settings',
        'tournaments',
        'tournament_players',
        'matches',
        'match_participants',
        'match_scorekeepers',
        'match_events',
        'match_messages',
        'match_results',
        'match_visits',
        'match_darts',
        'equipment',
    ];

    /**
     * Newer than the first version: since which one, and the migration they came with. An older version that runs
     * after a rollback leaves them in place and does not save them.
     */
    private const ADDED = [
        ['since' => '0.7.0', 'migration' => '2027_01_04_000000_add_tournaments', 'tables' => ['tournaments', 'tournament_players']],
        ['since' => '0.8.0', 'migration' => '2027_01_06_000000_add_equipment', 'tables' => ['equipment']],
        ['since' => '0.13.0', 'migration' => '2027_01_08_000000_add_invitations_to_matches_and_chat', 'tables' => ['match_messages']],
    ];

    /** Belong to a running installation. Copies of sign-in sessions have no place in a backup. */
    private const TRANSIENT = ['sessions', 'cache', 'cache_locks'];

    private const KEEP_ALWAYS = 3;

    public const REASONS = ['manual', 'scheduled', 'pre-update', 'pre-restore', 'pre-reset'];

    /**
     * @return list<string>
     */
    public static function stored(): array
    {
        return array_values(array_diff(self::TABLES, self::TRANSIENT));
    }

    /**
     * The tables there are up to this migration. Others can be left over from before a rollback.
     *
     * @return list<string>
     */
    public static function storedAt(string $migration): array
    {
        $later = array_filter(self::ADDED, fn ($added) => $added['migration'] > $migration);

        return array_values(array_diff(self::stored(), ...array_column($later, 'tables')));
    }

    /**
     * What this version did not know yet.
     *
     * @return list<string>
     */
    public static function unknownTo(string $version): array
    {
        return array_merge([], ...array_column(array_filter(self::ADDED, fn ($added) => version_compare(ltrim($version, 'v'), $added['since'], '<')), 'tables'));
    }

    public function path(string $name): string
    {
        abort_unless(preg_match('/^[a-zA-Z0-9_-]+\.zip$/D', $name), 404);
        $path = storage_path('app/private/backups/'.$name);
        abort_unless(is_file($path) && ! is_link($path), 404);

        return $path;
    }

    public static function check(bool $valid): void
    {
        if (! $valid) {
            throw new RuntimeException('Invalid or incomplete backup');
        }
    }

    public function open(string $path): ZipArchive
    {
        $zip = new ZipArchive;
        self::check($zip->open($path, ZipArchive::RDONLY) === true);

        return $zip;
    }

    /**
     * @return array<mixed>
     */
    public function manifest(ZipArchive $zip): array
    {
        $raw = $zip->getFromName('manifest.json', 4194304);
        self::check(is_string($raw));

        return json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    }

    /**
     * @param  array<mixed>  $m
     * @return array<mixed>
     */
    private function info(string $path, array $m): array
    {
        return [
            'name' => basename($path),
            'size' => filesize($path),
            'version' => $m['appVersion'],
            'createdAt' => $m['createdAt'],
            'reason' => $m['reason'],
        ];
    }

    /**
     * @return array<mixed>
     */
    public function all(): array
    {
        $paths = glob(storage_path('app/private/backups/*.zip')) ?: [];
        rsort($paths);
        $out = [];
        foreach ($paths as $path) {
            try {
                $zip = $this->open($this->path(basename($path)));
                $out[] = $this->info($path, $this->manifest($zip));
                $zip->close();
            } catch (\Throwable) {
                continue;
            }
        }

        return $out;
    }

    private function table(string $table, string $path): int
    {
        $fp = fopen($path, 'xb');
        chmod($path, 0600);
        $n = 0;
        $key = $table === 'settings' ? 'key' : 'id';
        try {
            foreach (DB::table($table)->lazyById(200, $key) as $row) {
                $line = json_encode($row, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)."\n";
                self::check(fwrite($fp, $line) === strlen($line));
                $n++;
            }
        } finally {
            fclose($fp);
        }

        return $n;
    }

    /**
     * @param  string|null  $version  the version the data belongs to, if it is not the running one
     * @return array<mixed>
     */
    public function create(string $reason, ?string $version = null): array
    {
        self::check(in_array($reason, self::REASONS, true));
        $dir = storage_path('app/private/backups');
        File::ensureDirectoryExists($dir, 0700);
        $name = now()->format('Ymd-His-u')."-$reason-".Str::lower(Str::random(6));
        $tmp = "$dir/.$name";
        mkdir($tmp, 0700);
        try {
            $zip = new ZipArchive;
            self::check($zip->open("$tmp/data.zip", ZipArchive::CREATE | ZipArchive::EXCL) === true);
            $m = [
                'formatVersion' => 1,
                'appVersion' => $version ?? UpdateStatus::installed()['version'],
                'createdAt' => now()->toISOString(),
                'reason' => $reason,
            ];
            DB::transaction(function () use (&$m, $zip, $tmp) {
                $m['lastMigration'] = DB::table('migrations')->max('migration');
                foreach (self::storedAt($m['lastMigration']) as $table) {
                    if (! Schema::hasTable($table)) {
                        continue;
                    }
                    $m['tables'][$table] = $this->table($table, "$tmp/$table");
                    $this->add($zip, $m, "$tmp/$table", "tables/$table.jsonl");
                }
            });
            $uploads = storage_path('app/private/uploads');
            if (is_dir($uploads) && ! is_link($uploads)) {
                foreach ((new Finder)->files()->ignoreDotFiles(false)->in($uploads) as $file) {
                    if (! $file->isLink()) {
                        $this->add($zip, $m, $file->getPathname(), 'files/'.$file->getRelativePathname());
                    }
                }
            }
            if (is_file(app()->environmentFilePath())) {
                $this->add($zip, $m, app()->environmentFilePath(), 'config/env');
            }
            self::check($zip->addFromString('manifest.json', json_encode($m, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT)));
            self::check($zip->close());
            $path = "$dir/$name.zip";
            self::check(chmod("$tmp/data.zip", 0600) && rename("$tmp/data.zip", $path));

            return $this->info($path, $m);
        } finally {
            File::deleteDirectory($tmp);
        }
    }

    /**
     * @param  array<mixed>  $m
     */
    private function add(ZipArchive $zip, array &$m, string $path, string $key): void
    {
        $m['sha256'][$key] = hash_file('sha256', $path);
        self::check($zip->addFile($path, $key));
        $zip->setExternalAttributesName($key, ZipArchive::OPSYS_UNIX, 0100600 << 16);
    }

    public function download(string $name): string
    {
        $path = $this->path($name);
        $tmp = tempnam(dirname($path), '.download-');
        try {
            self::check(copy($path, $tmp));
            $zip = new ZipArchive;
            self::check($zip->open($tmp) === true);
            $m = $this->manifest($zip);
            if ($zip->locateName('config/env') !== false) {
                self::check($zip->deleteName('config/env'));
            }
            unset($m['sha256']['config/env']);
            self::check($zip->addFromString('manifest.json', json_encode($m, JSON_THROW_ON_ERROR)) && $zip->close());
            chmod($tmp, 0600);

            return $tmp;
        } catch (\Throwable $e) {
            unlink($tmp);
            throw $e;
        }
    }

    public function prune(): void
    {
        $cutoff = now()->subDays(Settings::get()['backupKeepDays'])->toISOString();
        foreach ($this->all() as $i => $item) {
            // Newest first. The last few stay, however old they are.
            if ($i >= self::KEEP_ALWAYS && $item['createdAt'] < $cutoff) {
                unlink($this->path($item['name']));
            }
        }
        DB::table('invitations')->where('expires_at', '<=', Input::now())->delete();
    }
}

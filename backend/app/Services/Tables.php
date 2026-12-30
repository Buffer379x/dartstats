<?php

namespace App\Services;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/**
 * The database may hold foreign tables, even ones whose name starts with our prefix. Before anything
 * is dropped it has to be certain that a table is ours: either the migrations that create all tables
 * are on record, or this installation noted that none of the names was taken when it began.
 */
final class Tables
{
    private const CREATED_BY = [
        '0001_01_01_000000_create_users_table',
        '0001_01_01_000001_create_cache_table',
        '2026_12_30_000000_create_dartstats_tables',
    ];

    /**
     * @return list<string>
     */
    private static function existing(): array
    {
        return array_values(array_filter(Backups::TABLES, fn ($table) => Schema::hasTable($table)));
    }

    private static function complete(): bool
    {
        try {
            return DB::table('migrations')->whereIn('migration', self::CREATED_BY)->count() === count(self::CREATED_BY);
        } catch (QueryException) {
            return false;
        }
    }

    /** Throws if one of our names belongs to somebody else. */
    public static function claim(): void
    {
        $note = storage_path('app/private/tables-owned');
        $c = DB::connection();
        $id = hash('sha256', json_encode([$c->getConfig('host'), $c->getConfig('port'), $c->getDatabaseName(), $c->getTablePrefix()], JSON_THROW_ON_ERROR));
        $existing = self::existing();
        if ($existing && ! self::complete() && (! is_file($note) || trim((string) file_get_contents($note)) !== $id)) {
            throw new RuntimeException('Foreign tables use this prefix: '.implode(', ', array_map(fn ($t) => $c->getTablePrefix().$t, $existing)).'. Choose another DB_PREFIX. Nothing was changed.');
        }
        File::ensureDirectoryExists(dirname($note), 0700);
        Backups::check(file_put_contents($note, $id) === strlen($id));
    }

    /** Only after claim(). */
    public static function drop(): void
    {
        foreach (array_reverse(Backups::TABLES) as $table) {
            Schema::dropIfExists($table);
        }
    }

    /**
     * For a first installation. MySQL commits every CREATE TABLE on its own, so an interrupted run
     * leaves tables without a record. They hold no data yet and are removed.
     */
    public static function prepare(): void
    {
        self::claim();
        if (! self::complete()) {
            self::drop();
        }
    }
}

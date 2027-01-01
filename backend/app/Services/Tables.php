<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/**
 * The database may hold foreign tables, even ones whose name starts with our prefix. Before anything
 * is dropped it has to be certain that a table is ours: either the migrations that create all tables
 * are on record, or a note says that this installation is in the middle of creating them. The note
 * is written only when none of the names was taken or all were ours, and removed at the end.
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

    public static function complete(): bool
    {
        // Any other database error has to surface: it must never look like an unfinished installation.
        return Schema::hasColumn('migrations', 'migration')
            && DB::table('migrations')->whereIn('migration', self::CREATED_BY)->distinct()->count('migration') === count(self::CREATED_BY);
    }

    private static function note(): string
    {
        return storage_path('app/private/tables-in-progress');
    }

    /** Of the database and the prefix. */
    private static function id(): string
    {
        $c = DB::connection();

        return hash('sha256', json_encode([$c->getConfig('host'), $c->getConfig('port'), $c->getDatabaseName(), $c->getTablePrefix()], JSON_THROW_ON_ERROR));
    }

    /** Throws if one of our names belongs to somebody else. Call release() when the tables are complete. */
    public static function claim(): void
    {
        $note = self::note();
        $id = self::id();
        $existing = self::existing();
        if ($existing && ! self::complete() && (! is_file($note) || trim((string) file_get_contents($note)) !== $id)) {
            throw new RuntimeException('Foreign tables use this prefix: '.implode(', ', array_map(fn ($t) => DB::connection()->getTablePrefix().$t, $existing)).'. Choose another DB_PREFIX. Nothing was changed.');
        }
        File::ensureDirectoryExists(dirname($note), 0700);
        Backups::check(file_put_contents($note, $id) === strlen($id));
    }

    public static function release(): void
    {
        File::delete(self::note());
    }

    /** Only after claim(), and only where that was: the .env may have changed between two requests. */
    public static function drop(): void
    {
        Backups::check(is_file(self::note()) && hash_equals(self::id(), trim((string) file_get_contents(self::note()))));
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
        if (! self::complete()) {
            self::claim();
            self::drop();
        }
    }
}

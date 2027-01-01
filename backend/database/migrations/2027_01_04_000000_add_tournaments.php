<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Without foreign keys to the older tables: a version from before this one drops those when it
// restores a backup, and does not know that anything depends on them. For the same reason the new
// tables may be there already when that version is updated again.
return new class extends Migration
{
    public function up(): void
    {
        // MySQL and MariaDB keep what was done before an interruption, so every step looks for itself.
        if (! Schema::hasTable('tournaments')) {
            Schema::create('tournaments', function (Blueprint $t) {
                $t->uuid('id')->primary();
                $t->string('name', 100);
                $t->string('kind', 24);
                $t->json('config');
                $t->json('data');
                $t->uuid('league_id')->nullable();
                $t->unsignedInteger('season')->nullable();
                $t->unsignedBigInteger('created_by')->nullable();
                $t->dateTime('created_at', 6);
            });
        }
        $this->index('tournaments', 'created_by');
        if (! Schema::hasIndex('tournaments', ['league_id', 'season'], 'unique')) {
            Schema::table('tournaments', fn (Blueprint $t) => $t->unique(['league_id', 'season']));
        }
        if (! Schema::hasTable('tournament_players')) {
            Schema::create('tournament_players', function (Blueprint $t) {
                $t->id();
                $t->uuid('tournament_id');
                $t->uuid('player_id');
                $t->unsignedInteger('entrant');
                $t->unsignedInteger('position');
            });
        }
        $this->index('tournament_players', 'player_id');
        // The automatic name would leave no room for a prefix.
        if (! Schema::hasIndex('tournament_players', 'tournament_entry_unique')) {
            Schema::table('tournament_players', fn (Blueprint $t) => $t->unique(['tournament_id', 'player_id'], 'tournament_entry_unique'));
        }
        if (! Schema::getForeignKeys('tournament_players')) {
            Schema::table('tournament_players', fn (Blueprint $t) => $t->foreign('tournament_id')->references('id')->on('tournaments')->cascadeOnDelete());
        }
        if (! Schema::hasColumn('matches', 'tournament_id')) {
            Schema::table('matches', fn (Blueprint $t) => $t->uuid('tournament_id')->nullable());
        }
        if (! Schema::hasColumn('matches', 'fixture')) {
            Schema::table('matches', fn (Blueprint $t) => $t->string('fixture', 16)->nullable());
        }
        $this->index('matches', 'tournament_id');
    }

    private function index(string $table, string $column): void
    {
        if (! Schema::hasIndex($table, [$column])) {
            Schema::table($table, fn (Blueprint $t) => $t->index($column));
        }
    }

    public function down(): void
    {
        Schema::table('matches', function (Blueprint $t) {
            $t->dropIndex(['tournament_id']);
            $t->dropColumn(['tournament_id', 'fixture']);
        });
        Schema::dropIfExists('tournament_players');
        Schema::dropIfExists('tournaments');
    }
};

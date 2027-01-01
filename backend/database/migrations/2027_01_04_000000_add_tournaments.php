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
        if (! Schema::hasColumns('tournaments', ['id', 'name', 'kind', 'config', 'data', 'created_by', 'created_at'])) {
            Schema::create('tournaments', function (Blueprint $t) {
                $t->uuid('id')->primary();
                $t->string('name', 100);
                $t->string('kind', 24);
                $t->json('config');
                $t->json('data');
                $t->unsignedBigInteger('created_by')->nullable()->index();
                $t->dateTime('created_at', 6);
            });
        }
        if (! Schema::hasColumns('tournament_players', ['tournament_id', 'player_id', 'entrant', 'position'])) {
            Schema::create('tournament_players', function (Blueprint $t) {
                $t->id();
                $t->foreignUuid('tournament_id')->constrained('tournaments')->cascadeOnDelete();
                $t->uuid('player_id')->index();
                $t->unsignedInteger('entrant');
                $t->unsignedInteger('position');
                // The automatic name would leave no room for a prefix.
                $t->unique(['tournament_id', 'player_id'], 'tournament_entry_unique');
            });
        }
        if (! Schema::hasColumn('matches', 'tournament_id')) {
            Schema::table('matches', function (Blueprint $t) {
                $t->uuid('tournament_id')->nullable()->index();
                $t->string('fixture', 16)->nullable();
            });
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

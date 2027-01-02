<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// Able to start over, for the reasons given with the tournaments.
return new class extends Migration
{
    public function up(): void
    {
        // From now on visits are confirmed unless somebody does not want that. Once, for everybody there is: whoever
        // chooses something else afterwards keeps it.
        foreach (DB::table('users')->orderBy('id')->get(['id', 'settings']) as $user) {
            $settings = ['confirmVisits' => 'always'] + json_decode($user->settings, true);
            DB::table('users')->where('id', $user->id)->update(['settings' => json_encode($settings)]);
        }
        // Matches that are being played carry the choice of their players. Devices only fetch what has changed.
        DB::table('matches')->where('status', 'live')->increment('revision');
        // Somebody has gone from the result to the home screen, and all others with them.
        if (! Schema::hasColumn('matches', 'closed')) {
            Schema::table('matches', fn (Blueprint $t) => $t->boolean('closed')->default(false));
        }
        // Invented by the administration to try something out. Goes with one click.
        foreach (['matches', 'tournaments'] as $table) {
            if (! Schema::hasColumn($table, 'demo')) {
                Schema::table($table, fn (Blueprint $t) => $t->boolean('demo')->default(false));
            }
            if (! Schema::hasIndex($table, ['demo'])) {
                Schema::table($table, fn (Blueprint $t) => $t->index('demo'));
            }
        }
    }

    public function down(): void
    {
        foreach (['matches', 'tournaments'] as $table) {
            Schema::table($table, fn (Blueprint $t) => $t->dropIndex(['demo']));
            Schema::table($table, fn (Blueprint $t) => $t->dropColumn('demo'));
        }
        Schema::table('matches', fn (Blueprint $t) => $t->dropColumn('closed'));
    }
};

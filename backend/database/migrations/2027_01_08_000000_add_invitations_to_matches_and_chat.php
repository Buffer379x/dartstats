<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// Without foreign keys and able to start over, for the reasons given with the tournaments. Whoever deletes a match
// deletes its messages too. What a version from before this one leaves behind goes with the next dartstats:prune.
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('match_messages')) {
            Schema::create('match_messages', function (Blueprint $t) {
                $t->id();
                $t->uuid('match_id');
                $t->uuid('message_id');
                $t->uuid('player_id');
                // A profile may get another owner, who has not written this.
                $t->unsignedBigInteger('user_id')->nullable();
                $t->string('text', 500);
                $t->dateTime('created_at', 6);
            });
        } elseif (array_diff(['id', 'match_id', 'message_id', 'player_id', 'user_id', 'text', 'created_at'], $columns = Schema::getColumnListing('match_messages')) || count($columns) !== 7) {
            throw new RuntimeException('A foreign table has the name '.DB::getTablePrefix().'match_messages. Nothing was changed.');
        }
        if (! Schema::hasIndex('match_messages', ['match_id', 'message_id'], 'unique')) {
            Schema::table('match_messages', fn (Blueprint $t) => $t->unique(['match_id', 'message_id']));
        }
        if (! Schema::hasColumn('matches', 'waiting')) {
            Schema::table('matches', fn (Blueprint $t) => $t->boolean('waiting')->default(false));
        }
    }

    public function down(): void
    {
        Schema::table('matches', fn (Blueprint $t) => $t->dropColumn('waiting'));
        Schema::dropIfExists('match_messages');
    }
};

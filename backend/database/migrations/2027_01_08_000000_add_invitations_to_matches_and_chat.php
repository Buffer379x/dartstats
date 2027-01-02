<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Able to start over, because MySQL keeps the column if the table fails.
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('matches', 'waiting')) {
            Schema::table('matches', fn (Blueprint $t) => $t->boolean('waiting')->default(false));
        }
        if (! Schema::hasTable('match_messages')) {
            Schema::create('match_messages', function (Blueprint $t) {
                $t->id();
                $t->foreignUuid('match_id')->constrained('matches')->cascadeOnDelete();
                $t->uuid('message_id');
                $t->foreignUuid('player_id')->constrained('players')->cascadeOnDelete();
                $t->string('text', 500);
                $t->dateTime('created_at', 6);
                $t->unique(['match_id', 'message_id']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('match_messages');
        Schema::table('matches', fn (Blueprint $t) => $t->dropColumn('waiting'));
    }
};

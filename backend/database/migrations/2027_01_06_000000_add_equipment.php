<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Without a foreign key to the players and able to start over, for the reasons given with the tournaments.
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('equipment')) {
            Schema::create('equipment', function (Blueprint $t) {
                $t->uuid('id')->primary();
                $t->uuid('player_id');
                $t->string('name', 100);
                $t->json('data');
                $t->dateTime('created_at', 6);
            });
        }
        if (! Schema::hasIndex('equipment', ['player_id'])) {
            Schema::table('equipment', fn (Blueprint $t) => $t->index('player_id'));
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('equipment');
    }
};

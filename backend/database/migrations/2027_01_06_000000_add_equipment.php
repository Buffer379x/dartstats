<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// Without a foreign key and able to start over, for the reasons given with the tournaments. It belongs to
// an account with its player, and only both together show it: a version from before this one leaves it behind when
// it deletes the account or restores a backup, and neither the next owner of the profile nor of the number must find it.
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('equipment')) {
            Schema::create('equipment', function (Blueprint $t) {
                $t->uuid('id')->primary();
                $t->unsignedBigInteger('user_id');
                $t->uuid('player_id');
                $t->string('name', 100);
                $t->json('data');
                $t->dateTime('created_at', 6);
            });
        } elseif (array_diff(['id', 'user_id', 'player_id', 'name', 'data', 'created_at'], $columns = Schema::getColumnListing('equipment')) || count($columns) !== 6) {
            throw new RuntimeException('A foreign table has the name '.DB::getTablePrefix().'equipment. Nothing was changed.');
        }
        if (! Schema::hasIndex('equipment', ['user_id'])) {
            Schema::table('equipment', fn (Blueprint $t) => $t->index('user_id'));
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('equipment');
    }
};

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Without a foreign key: the match before may be deleted, and a restore brings the rows in any order.
// Able to start over, because MySQL keeps the column if the index fails.
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('matches', 'rematch_of')) {
            Schema::table('matches', fn (Blueprint $t) => $t->uuid('rematch_of')->nullable());
        }
        if (! Schema::hasIndex('matches', ['rematch_of'])) {
            Schema::table('matches', fn (Blueprint $t) => $t->index('rematch_of'));
        }
    }

    public function down(): void
    {
        Schema::table('matches', fn (Blueprint $t) => $t->dropIndex(['rematch_of']));
        Schema::table('matches', fn (Blueprint $t) => $t->dropColumn('rematch_of'));
    }
};

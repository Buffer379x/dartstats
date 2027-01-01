<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// The legs the ghost throws again. Every device that may score needs them.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('matches', fn (Blueprint $t) => $t->json('ghost')->nullable());
    }

    public function down(): void
    {
        Schema::table('matches', fn (Blueprint $t) => $t->dropColumn('ghost'));
    }
};

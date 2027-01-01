<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('matches', function (Blueprint $t) {
            $t->boolean('remote')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('matches', function (Blueprint $t) {
            $t->dropColumn('remote');
        });
    }
};

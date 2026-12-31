<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// The input mode used to be stored as "quick" for every new account without being asked for.
return new class extends Migration
{
    public function up(): void
    {
        DB::table('users')->where('settings->inputMode', 'quick')->update(['settings->inputMode' => 'detailed']);
    }

    public function down(): void {}
};

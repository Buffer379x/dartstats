<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

// Where a leg may also end on other fields, nobody knows whether a miss was aimed at the double. Same rule as Projection.
return new class extends Migration
{
    public function up(): void
    {
        foreach (DB::table('matches')->where('mode', 'x01')->select('id', 'config')->lazyById(100) as $m) {
            if (json_decode($m->config, true)['out'] !== 'double') {
                DB::table('match_darts')
                    ->whereIn('visit_id', DB::table('match_visits')->where('match_id', $m->id)->select('id'))
                    ->update(['double_segment' => null]);
            }
        }
    }

    public function down(): void
    {
        // dartstats:rebuild-stats of the older version brings them back.
    }
};

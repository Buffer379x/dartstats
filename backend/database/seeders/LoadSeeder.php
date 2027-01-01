<?php

namespace Database\Seeders;

use App\Models\User;
use App\Services\MatchWriter;
use Illuminate\Support\Facades\DB;

/** Years of matches for measuring, on top of the demo data: LOAD_MATCHES=5000 php artisan db:seed --class=LoadSeeder */
class LoadSeeder extends DemoSeeder
{
    public function run(MatchWriter $writer): void
    {
        $this->refuseElsewhere();
        mt_srand(180);
        $user = User::where('username', 'ada')->firstOrFail();
        [$a, $b] = [$user->profile()->id, DB::table('players')->where('name', 'Ben')->value('id')];
        $count = (int) (getenv('LOAD_MATCHES') ?: 5000);
        for ($i = 0; $i < $count; $i++) {
            $this->play($writer, $user, $i % 3 === 2 ? [$a] : [$a, $b], $i, now()->subMinutes(($count - $i) * 300)->toImmutable(), false);
        }
    }
}

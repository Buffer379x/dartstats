<?php

namespace Database\Seeders;

use App\Models\User;
use App\Services\Accounts;
use App\Services\TestData;
use Carbon\CarbonImmutable;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/** Invented players and matches for development. Refuses to run anywhere else. */
class DemoSeeder extends Seeder
{
    public function run(TestData $data): void
    {
        $this->refuseElsewhere();
        DB::transaction(fn () => $this->seed($data));
    }

    protected function refuseElsewhere(): void
    {
        if (! app()->environment('local', 'testing')) {
            throw new RuntimeException('Demo data is for the local environment only.');
        }
    }

    private function seed(TestData $data): void
    {
        mt_srand(501);
        $ada = Accounts::create(['username' => 'ada', 'name' => 'Ada', 'password' => 'dartstats-demo'], 'admin');
        $ben = Accounts::create(['username' => 'ben', 'name' => 'Ben', 'password' => 'dartstats-demo'], 'user');
        foreach ([$ada, $ben] as $user) {
            // Most browser tests throw dart after dart. Those about the confirmation turn it on.
            $user->forceFill(['settings' => ['confirmVisits' => 'off'] + ($user->settings ?? [])])->save();
        }
        $guests = [];
        foreach (['Cleo', 'Dimitri', 'Eleni', 'Finn', 'Greta', 'Hugo'] as $name) {
            $guests[] = $id = (string) Str::uuid();
            DB::table('players')->insert(['id' => $id, 'name' => $name, 'created_by' => $ada->id]);
        }
        [$a, $b] = [$ada->profile()->id, $ben->profile()->id];
        $lineups = [[$a, $b], [$a, $b], [$a, $guests[0]], [$b, $a, $guests[1]], [$a], [$a, $b, ...$guests]];
        for ($i = 0; $i < 48; $i++) {
            $players = $lineups[$i % count($lineups)];
            $start = now()->subDays(intdiv((48 - $i) * 5, 3))->setTime(19, 0)->addMinutes($i * 7 % 60);
            $this->play($data, $ada, $players, $i, $start->toImmutable(), $i === 47);
        }
    }

    /**
     * @param  list<string>  $players
     */
    protected function play(TestData $data, User $user, array $players, int $i, CarbonImmutable $time, bool $unfinished): void
    {
        $config = $i % 7 === 3
            ? ['mode' => 'cricket', 'variant' => 'noscore']
            : ['mode' => 'x01', 'start' => [501, 501, 301, 701][$i % 4], 'in' => 'straight', 'out' => 'double'];
        $config['format'] = ['type' => 'first_to', 'legs' => count($players) === 2 ? 2 : 1, 'sets' => 1];
        $data->write($user, $players, $config, $time, detailed: $i % 2 === 0, unfinished: $unfinished);
    }
}

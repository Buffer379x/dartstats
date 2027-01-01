<?php

namespace Database\Seeders;

use App\Game\MatchEngine;
use App\Models\User;
use App\Services\Accounts;
use App\Services\MatchData;
use App\Services\MatchWriter;
use Carbon\CarbonImmutable;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/** Invented players and matches for development. Refuses to run anywhere else. */
class DemoSeeder extends Seeder
{
    private const SINGLES = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

    public function run(MatchWriter $writer): void
    {
        $this->refuseElsewhere();
        DB::transaction(fn () => $this->seed($writer));
    }

    protected function refuseElsewhere(): void
    {
        if (! app()->environment('local', 'testing')) {
            throw new RuntimeException('Demo data is for the local environment only.');
        }
    }

    private function seed(MatchWriter $writer): void
    {
        mt_srand(501);
        $ada = Accounts::create(['username' => 'ada', 'name' => 'Ada', 'password' => 'dartstats-demo'], 'admin');
        $ben = Accounts::create(['username' => 'ben', 'name' => 'Ben', 'password' => 'dartstats-demo'], 'user');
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
            $this->play($writer, $ada, $players, $i, $start->toImmutable(), $i === 47);
        }
    }

    /**
     * @param  list<string>  $players
     */
    protected function play(MatchWriter $writer, User $user, array $players, int $i, CarbonImmutable $time, bool $unfinished): void
    {
        $config = $i % 7 === 3
            ? ['mode' => 'cricket', 'variant' => 'noscore']
            : ['mode' => 'x01', 'start' => [501, 501, 301, 701][$i % 4], 'in' => 'straight', 'out' => 'double'];
        $config['format'] = ['type' => 'first_to', 'legs' => count($players) === 2 ? 2 : 1, 'sets' => 1];
        $match = [
            'id' => (string) Str::uuid(),
            'config' => $config,
            'context' => count($players) === 1 ? 'training' : 'match',
            'sides' => array_map(fn ($p) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $p]]], $players),
            'startedAt' => $time->toISOString(),
            'deviceId' => 'demo',
        ];
        $row = $writer->create($user, $match);
        $sides = MatchData::sides($row->id);
        $events = [];
        do {
            $state = MatchEngine::replay($config, $sides, $events);
            if ($state['status'] === 'finished' || ($unfinished && count($events) > 4)) {
                break;
            }
            $time = $time->addSeconds(35);
            $side = $state['sides'][$state['throwerSide']];
            $visit = $config['mode'] === 'cricket' ? $this->cricket($side) : $this->x01($side['points'], $i % 2 === 0);
            $events[] = [
                'id' => (string) Str::uuid(),
                'type' => 'visit',
                'payload' => ['participant' => $state['thrower']] + $visit,
                'createdAt' => $time->toISOString(),
            ];
        } while (count($events) < 900);
        $writer->append($row, $user, ['deviceId' => 'demo', 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events]);
    }

    /**
     * @return array<string, mixed>
     */
    private function x01(int $left, bool $detailed): array
    {
        $before = $left;
        $darts = [];
        $attempts = 0;
        while (count($darts) < 3) {
            $attempt = $left <= 40 && $left % 2 === 0;
            $attempts += (int) $attempt;
            $dart = match (true) {
                $attempt => $this->aim('D', intdiv($left, 2)),
                $left < 60 => 'S'.min(20, max(1, $left - 32 > 0 ? $left - 32 : 1)),
                default => $this->aim('T', 20),
            };
            $darts[] = $dart;
            $left -= $dart === 'M' ? 0 : (int) substr($dart, 1) * ['S' => 1, 'D' => 2, 'T' => 3][$dart[0]];
            if ($left < 2) {
                break;
            }
        }
        if ($detailed) {
            return ['kind' => 'darts', 'darts' => $darts];
        }
        $out = $left === 0 && end($darts)[0] === 'D';
        $bust = $left < 2 && ! $out;

        return ['kind' => 'total', 'total' => $bust ? null : $before - $left, 'bust' => $bust]
            + ($out || $bust ? ['dartsUsed' => count($darts)] : [])
            + (mt_rand(0, 9) < 7 && $attempts > 0 ? ['doubleAttempts' => $attempts] : []);
    }

    /**
     * @param  array<string, mixed>  $side
     * @return array<string, mixed>
     */
    private function cricket(array $side): array
    {
        $open = array_keys(array_filter($side['marks'], fn ($m) => $m < 3));
        $target = (int) ($open ? max(array_diff($open, [25]) ?: [25]) : 20);
        $left = array_sum(array_map(fn ($m) => 3 - $m, $side['marks']));
        if ($left === 1) {
            return ['kind' => 'darts', 'darts' => [$target === 25 ? 'SB' : 'S'.$target]];
        }
        $darts = [];
        while (count($darts) < 3) {
            // Near the end single marks only, so the visit never goes on after the winning dart.
            $darts[] = $left < 9 ? (count($darts) === 0 ? ($target === 25 ? 'SB' : 'S'.$target) : 'M')
                : ($target === 25 ? (mt_rand(0, 3) ? 'M' : 'SB') : $this->aim('T', $target));
        }

        return ['kind' => 'darts', 'darts' => $darts];
    }

    private function aim(string $ring, int $segment): string
    {
        $roll = mt_rand(1, 100);
        $at = array_search($segment, self::SINGLES, true);

        return match (true) {
            $roll <= ($ring === 'T' ? 14 : 24) => $ring.$segment,
            $roll <= 60 => $ring === 'D' ? 'M' : 'S'.$segment,
            $roll <= 90 => 'S'.self::SINGLES[($at + ($roll % 2 ? 1 : 19)) % 20],
            default => 'M',
        };
    }
}

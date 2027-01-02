<?php

namespace App\Services;

use App\Game\MatchEngine;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Invented matches for the players there are, to try the app out with. Each carries a mark. While there is one of
 * them the app says so on every screen, and with the mark they all go again without touching what was really played.
 */
final class TestData
{
    private const SINGLES = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

    private const DAYS = 90;

    /** In one request. It has to be over well before the host ends it. */
    private const MATCHES = 8;

    private const DEVICE = 'demo';

    /** The chance of a good visit, from 0 to 1. null: a pub player. */
    private ?float $skill = null;

    public function __construct(private MatchWriter $writer) {}

    public static function present(): bool
    {
        return DB::table('matches')->where('demo', true)->exists() || DB::table('tournaments')->where('demo', true)->exists();
    }

    /**
     * @return array{matches: int, tournaments: int}
     */
    public static function count(): array
    {
        return ['matches' => DB::table('matches')->where('demo', true)->count(), 'tournaments' => DB::table('tournaments')->where('demo', true)->count()];
    }

    /** Matches that were really played in an invented tournament stay, as with any other. */
    public static function clear(): void
    {
        DB::transaction(function () {
            foreach (DB::table('tournaments')->where('demo', true)->orderBy('id')->lockForUpdate()->pluck('id') as $id) {
                Tournaments::delete($id);
            }
            $ids = DB::table('matches')->where('demo', true)->orderBy('id')->lockForUpdate()->pluck('id');
            foreach ($ids->chunk(200) as $chunk) {
                DB::table('match_messages')->whereIn('match_id', $chunk)->delete();
                DB::table('matches')->whereIn('id', $chunk)->delete();
            }
        }, 3);
    }

    /**
     * Everybody who could be chosen for a match.
     *
     * @return list<string>
     */
    private static function players(): array
    {
        return DB::table('players')->whereNull('merged_into_id')->whereNull('archived_at')->whereNotIn('id', Bots::ids())->pluck('id')->shuffle()->values()->all();
    }

    /** Some more of them, spread over the last weeks. */
    public function matches(User $user): void
    {
        $players = self::players();
        for ($i = 0; $i < self::MATCHES; $i++) {
            shuffle($players);
            $roll = mt_rand(1, 10);
            // Most matches are played by two, some by more, and now and then somebody trains.
            $line = array_slice($players, 0, $roll <= 2 ? 1 : ($roll <= 8 ? 2 : mt_rand(3, 4)));
            $start = now()->subMinutes(mt_rand(12 * 60, self::DAYS * 24 * 60))->setTime(mt_rand(17, 21), mt_rand(0, 59))->subDay();
            $legs = count($line) === 2 ? mt_rand(2, 3) : 1;
            $this->play($user, $line, self::config(count($line) === 1, $legs), $start->toImmutable());
        }
    }

    /**
     * @return array<string, mixed>
     */
    private static function config(bool $alone, int $legs): array
    {
        $format = ['type' => 'first_to', 'legs' => $legs, 'sets' => 1];

        return match (mt_rand(1, 10)) {
            1, 2 => ['mode' => 'cricket', 'variant' => 'noscore'],
            3 => ['mode' => 'clock', 'hit' => 'any'],
            4 => ['mode' => 'highscore', 'rounds' => 10],
            5, 6 => ['mode' => 'x01', 'start' => 301, 'in' => 'straight', 'out' => 'double'],
            default => ['mode' => 'x01', 'start' => 501, 'in' => 'straight', 'out' => 'double'],
        } + ['format' => $alone ? ['legs' => 1] + $format : $format];
    }

    /** A knockout that is over, or a league in which one match is still to be played. */
    public function tournament(User $user, string $kind, string $name): void
    {
        $players = self::players();
        $size = min(count($players), $kind === 'league' ? 5 : (count($players) < 8 ? 4 : 8));
        if ($size < 2) {
            return;
        }
        $config = ['mode' => 'x01', 'start' => 301, 'in' => 'straight', 'out' => 'double', 'format' => ['type' => 'first_to', 'legs' => 2, 'sets' => 1]];
        $id = (string) Str::uuid();
        $time = now()->subDays(mt_rand(3, 30))->setTime(18, 0)->toImmutable();
        DB::transaction(function () use ($id, $name, $kind, $config, $players, $size, $user, $time) {
            Tournaments::insert([
                'id' => $id, 'name' => $name, 'kind' => $kind, 'config' => $config, 'third' => $size > 3 && $kind === 'knockout',
                'entrants' => array_map(fn ($p) => ['name' => null, 'playerIds' => [$p]], array_slice($players, 0, $size)),
            ], $kind === 'league' ? ['league_id' => $id, 'season' => 1] : ['league_id' => null, 'season' => null], $user);
            DB::table('tournaments')->where('id', $id)->update(['demo' => true, 'created_at' => $time]);
        });
        // Somebody may really play in it meanwhile. Their match is left to them, and what comes after it too. And none
        // twice: a player who has just been merged no longer fits, and their match stays outside.
        $tried = [];
        do {
            $t = Tournaments::resource(DB::table('tournaments')->where('id', $id)->firstOrFail(), $user);
            $open = array_values(array_filter(array_merge(...$t['rounds']), fn ($f) => ! in_array($f['id'], $tried, true) && $f['winner'] === null && $f['match'] === null && ! in_array(null, $f['entrants'], true)));
            if (count($open) <= ($kind === 'league' ? 1 : 0)) {
                return;
            }
            $line = array_map(fn ($e) => $t['entrants'][$e]['members'][0]['playerId'], $open[0]['entrants']);
            $tried[] = $open[0]['id'];
            $time = $time->addMinutes(25);
            $this->play($user, $line, $config, $time, ['id' => $id, 'fixture' => $open[0]['id']]);
        } while (true);
    }

    /**
     * @param  list<string>  $players
     * @param  array<string, mixed>  $config
     * @param  array{id: string, fixture: string}|null  $tournament
     */
    private function play(User $user, array $players, array $config, CarbonImmutable $time, ?array $tournament = null): void
    {
        // Everybody has a strength of their own, the same each time, and gets a little better.
        $progress = 1 - min(1, $time->diffInDays(now()) / self::DAYS);
        $skills = array_map(fn ($p) => (hexdec(substr(hash('sha256', $p), 0, 4)) / 65535) * 0.75 + $progress * 0.25, $players);
        DB::transaction(function () use ($user, $players, $config, $time, $tournament, $skills) {
            $row = $this->write($user, $players, $config, $time, $skills, tournament: $tournament);
            // Nobody has to say yes to what was never played.
            DB::table('match_participants')->where('match_id', $row->id)->update(['consent' => 'accepted']);
            DB::table('matches')->where('id', $row->id)->update(['demo' => true]);
        });
    }

    /**
     * @param  list<string>  $players
     * @param  array<string, mixed>  $config
     * @param  list<float>  $skills  By player. Without them everybody is a pub player.
     * @param  array{id: string, fixture: string}|null  $tournament
     */
    public function write(User $user, array $players, array $config, CarbonImmutable $time, array $skills = [], bool $detailed = true, bool $unfinished = false, ?array $tournament = null): \stdClass
    {
        $row = $this->writer->create($user, [
            'id' => (string) Str::uuid(),
            'config' => $config,
            'context' => count($players) === 1 ? 'training' : 'match',
            'sides' => array_map(fn ($p) => ['name' => null, 'members' => [['id' => (string) Str::uuid(), 'playerId' => $p]]], $players),
            'startedAt' => $time->toISOString(),
            'deviceId' => self::DEVICE,
        ] + ($tournament ? ['tournament' => $tournament] : []));
        $sides = MatchData::sides($row->id);
        $events = [];
        do {
            $state = MatchEngine::replay($config, $sides, $events);
            if ($state['status'] === 'finished' || ($unfinished && count($events) > 4)) {
                break;
            }
            $time = $time->addSeconds(35);
            $this->skill = $skills[$state['throwerSide']] ?? null;
            $side = $state['sides'][$state['throwerSide']];
            $visit = match ($config['mode']) {
                'cricket' => $this->cricket($side),
                'clock' => $this->clock($side['points']),
                'highscore' => ['kind' => 'darts', 'darts' => [$this->aim('T', 20), $this->aim('T', 20), $this->aim('T', 20)]],
                default => $this->x01($side['points'], $detailed),
            };
            $events[] = [
                'id' => (string) Str::uuid(),
                'type' => 'visit',
                'payload' => ['participant' => $state['thrower']] + $visit,
                'createdAt' => $time->toISOString(),
            ];
        } while (count($events) < 500);
        $this->writer->append($row, $user, ['deviceId' => self::DEVICE, 'leaseEpoch' => 1, 'baseVersion' => 0, 'events' => $events]);

        return $row;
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

    /**
     * @return array<string, mixed>
     */
    private function clock(int $done): array
    {
        $darts = [];
        while (count($darts) < 3 && $done < 21) {
            $hit = mt_rand(1, 100) <= ($done === 20 ? 15 : 35) + (int) ($this->skill * 35);
            $darts[] = ! $hit ? 'M' : ($done === 20 ? 'SB' : 'S'.($done + 1));
            $done += (int) $hit;
        }

        return ['kind' => 'darts', 'darts' => $darts];
    }

    private function aim(string $ring, int $segment): string
    {
        $roll = mt_rand(1, 100);
        $at = array_search($segment, self::SINGLES, true);
        $hits = match (true) {
            $this->skill === null => $ring === 'T' ? 14 : 24,
            $ring === 'T' => 6 + $this->skill * 26,
            default => 14 + $this->skill * 26,
        };

        return match (true) {
            $roll <= $hits => $ring.$segment,
            $roll <= 60 => $ring === 'D' ? 'M' : 'S'.$segment,
            $roll <= 90 => 'S'.self::SINGLES[($at + ($roll % 2 ? 1 : 19)) % 20],
            default => 'M',
        };
    }
}

<?php

namespace Tests\Unit;

use App\Game\Draw;
use PHPUnit\Framework\TestCase;

class DrawTest extends TestCase
{
    public function test_a_knockout_needs_one_match_less_than_entrants_and_keeps_the_best_apart(): void
    {
        for ($n = 2; $n <= 32; $n++) {
            $rounds = Draw::knockout($n, false);
            $fixtures = array_merge(...$rounds);
            $this->assertCount($n - 1, $fixtures);
            $this->assertCount(1, end($rounds));
            $sources = array_merge(...array_column($fixtures, 'sides'));
            $entrants = array_filter($sources, is_int(...));
            sort($entrants);
            $this->assertSame(range(0, $n - 1), $entrants);
            $winners = array_column(array_filter($sources, is_array(...)), 'winnerOf');
            $this->assertCount($n - 2, array_unique($winners));
            // Whoever is listed first always wins: the first two meet in the final.
            $won = [];
            foreach ($fixtures as $f) {
                $pair = array_map(fn ($s) => is_int($s) ? $s : $won[$s['winnerOf']], $f['sides']);
                $won[$f['id']] = min($pair);
            }
            $this->assertSame([0, 1], $pair);
        }
    }

    public function test_the_losers_of_the_semifinals_play_for_the_third_place(): void
    {
        $this->assertSame([['id' => 'r1-2', 'sides' => [1, 2]]], Draw::knockout(3, true)[0]);
        $this->assertCount(1, Draw::knockout(3, true)[1]);
        $last = Draw::knockout(5, true)[2];
        $this->assertSame([Draw::THIRD, 'r3-1'], array_column($last, 'id'));
        $this->assertSame([['loserOf' => 'r2-1'], ['loserOf' => 'r2-2']], $last[0]['sides']);
    }

    public function test_in_a_league_everybody_meets_everybody_and_begins_equally_often(): void
    {
        for ($n = 2; $n <= 16; $n++) {
            foreach ([1, 2] as $times) {
                $rounds = Draw::league($n, $times);
                $this->assertCount(($n % 2 ? $n : $n - 1) * $times, $rounds);
                $met = $begun = [];
                foreach ($rounds as $round) {
                    $busy = array_merge(...array_column($round, 'sides'));
                    $this->assertSame(array_unique($busy), $busy);
                    foreach ($round as ['sides' => [$a, $b]]) {
                        $met[min($a, $b).'-'.max($a, $b)][] = $a;
                        $begun[$a] = ($begun[$a] ?? 0) + 1;
                    }
                }
                $this->assertCount($n * ($n - 1) / 2, $met);
                foreach ($met as $starters) {
                    $this->assertCount($times, array_unique($starters));
                }
                $begun += array_fill(0, $n, 0);
                $this->assertLessThanOrEqual($times === 2 ? 0 : 2, max($begun) - min($begun), "$n entrants");
                $ids = array_column(array_merge(...$rounds), 'id');
                $this->assertSame(array_unique($ids), $ids);
            }
        }
    }
}

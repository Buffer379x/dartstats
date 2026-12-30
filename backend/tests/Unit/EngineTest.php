<?php

namespace Tests\Unit;

use App\Game\Checkout;
use App\Game\EngineException;
use App\Game\Finish;
use App\Game\MatchEngine;
use App\Game\Summary;
use App\Http\Input;
use PHPUnit\Framework\TestCase;

class EngineTest extends TestCase
{
    public function test_vectors(): void
    {
        $data = json_decode(file_get_contents(__DIR__.'/../../../shared/conformance/generated.json'), true, 512, JSON_THROW_ON_ERROR);
        foreach ($data['matches'] as $m) {
            try {
                $actual = MatchEngine::replay($m['config'], $m['sides'], $m['events']);
            } catch (EngineException $e) {
                $actual = ['error' => $e->getMessage()];
            }
            $this->assertSame(Input::canonical($m['expected']), Input::canonical($actual), $m['name']);
        }
        foreach ($data['finish'] as $v) {
            $this->assertSame($v['darts'], Finish::minDartsToFinish($v['remaining'], $v['out']));
        }
        foreach ($data['totals'] as $v) {
            $this->assertSame($v['totals'], Finish::possibleTotals($v['opened'], $v['in']));
        }
        foreach ($data['attempts'] as $v) {
            $this->assertSame($v['possible'], Finish::attemptsPossible($v['before'], $v['after'], $v['bust'], $v['out'], $v['opened'], $v['in'], $v['darts']));
        }
    }

    public function test_checkout_and_summaries(): void
    {
        foreach ([
            170 => 'T20 T20 DB',
            167 => 'T20 T19 DB',
            160 => 'T20 T20 D20',
            100 => 'T20 D20',
            40 => 'D20',
            60 => 'S20 D20',
            141 => 'T20 T19 D12',
        ] as $n => $codes) {
            $this->assertSame($codes, implode(' ', Checkout::suggestCheckouts($n, 3, 'double')[0]));
        }
        $this->assertSame([], Checkout::suggestCheckouts(159, 3, 'double'));
        $state = ['visits' => [[
            'participant' => 'p',
            'score' => 100,
            'marks' => null,
            'round' => 1,
            'dartsThrown' => 2,
            'checkout' => 100,
            'doubleAttempts' => null,
        ]]];
        [$played,$absent] = Summary::summarize($state, ['p', 'q']);
        $this->assertSame(150.0, $played['average']);
        $this->assertNull($played['doubleHits']);
        $this->assertNull($absent['first9']);
    }

    public function test_bad_inputs(): void
    {
        $c = [
            'mode' => 'x01',
            'start' => 501,
            'in' => 'straight',
            'out' => 'double',
            'format' => ['type' => 'first_to', 'legs' => 1, 'sets' => 1],
        ];
        $s = [['members' => ['a']]];
        foreach ([[], false, null, 1.3, '42', ['nested']] as $bad) {
            foreach ([
                [$bad, $s, []],
                [$c, [['members' => [$bad, $bad]]], []],
                [$c, $s, [$bad]],
                [
                    $c,
                    $s,
                    [['id' => 'x', 'type' => 'visit', 'payload' => ['participant' => 'a', 'kind' => 'total', 'total' => $bad]]],
                ],
                [
                    $c,
                    $s,
                    [[
                        'id' => 'x',
                        'type' => 'visit',
                        'payload' => ['participant' => 'a', 'kind' => 'darts', 'darts' => [$bad]],
                    ]],
                ],
            ] as $args) {
                try {
                    MatchEngine::replay(...$args);
                    $this->fail();
                } catch (EngineException $e) {
                    $this->assertNotEmpty($e->getMessage());
                }
            }
        }
    }
}

<?php

namespace App\Http\Controllers;

use App\Http\Input;
use App\Services\Equipment;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

final class ExportController extends Controller
{
    public function download(): Response
    {
        $format = Input::read(['format' => 'required|string|in:json,csv'])['format'];
        $me = Auth::user()->me();

        return response()->streamDownload(function () use ($me, $format) {
            $csv = $format === 'csv';
            $out = fopen('php://output', 'wb');
            $q = DB::table('match_participants as p')
                ->join('matches as m', 'p.match_id', 'm.id')
                ->where('p.player_id', $me['playerId']);
            if (! $csv) {
                echo '{"user":'.json_encode($me).',"equipment":'.json_encode(Equipment::list($me['playerId'])).',"matches":[';
                $first = true;
                foreach ($q->clone()
                    ->orderBy('m.id')
                    ->select('m.id', 'm.context', 'm.mode', 'm.status', 'p.side', 'p.consent', 'm.started_at', 'm.finished_at')
                    ->lazy(250) as $r) {
                    echo ($first ? '' : ',').json_encode([
                        'id' => $r->id,
                        'mode' => $r->mode,
                        'context' => $r->context,
                        'status' => $r->status,
                        'side' => $r->side,
                        'consent' => $r->consent,
                        'startedAt' => Input::iso($r->started_at),
                        'finishedAt' => Input::iso($r->finished_at),
                    ]);
                    $first = false;
                }
                echo '],"visits":[';
            }
            $first = true;
            $fields = [
                'match_id',
                'event_id',
                'participant_id',
                'side',
                'set_no',
                'leg_no',
                'round_no',
                'kind',
                'darts',
                'score',
                'marks',
                'darts_thrown',
                'points_before',
                'points_after',
                'bust',
                'finish',
                'checkout',
                'double_attempts',
            ];
            if ($csv) {
                fputcsv($out, $fields, escape: '');
            }
            foreach ($q->join('match_visits as v', 'v.participant_id', 'p.id')
                ->select(array_map(fn ($k) => 'v.'.$k, $fields))
                ->orderBy('v.id')
                ->lazy(250) as $row) {
                if ($csv) {
                    fputcsv($out, (array) $row, escape: '');
                } else {
                    $data = [];
                    foreach ((array) $row as $k => $value) {
                        $data[Str::camel($k)] = $k === 'darts' && $value ? json_decode($value) : $value;
                    }
                    echo ($first ? '' : ',').json_encode($data);
                }
                $first = false;
            }
            if (! $csv) {
                echo ']}';
            }
            fclose($out);
        }, "dartstats.$format", ['Content-Type' => $format === 'csv' ? 'text/csv' : 'application/json']);
    }
}

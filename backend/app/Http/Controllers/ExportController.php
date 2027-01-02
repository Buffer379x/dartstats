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
                echo '{"user":'.json_encode($me).',"equipment":'.json_encode(Equipment::list(Auth::user())).',"matches":[';
                $first = true;
                foreach ($q->clone()
                    ->orderBy('m.started_at')->orderBy('m.id')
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
            // A few matches at a time: a page in the middle of all visits would mean sorting them all again.
            $visits = $q->orderBy('m.started_at')->orderBy('m.id')->pluck('p.id')->chunk(50)->lazy()
                ->flatMap(fn ($some) => DB::table('match_visits')->whereIn('participant_id', $some)->orderBy('id')->get($fields));
            foreach ($visits as $row) {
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
                echo '],"messages":[';
                $first = true;
                foreach (DB::table('match_messages')->where('user_id', $me['id'])->where('player_id', $me['playerId'])->orderBy('id')->lazy(250) as $c) {
                    echo ($first ? '' : ',').json_encode(['matchId' => $c->match_id, 'text' => $c->text, 'sentAt' => Input::iso($c->created_at)]);
                    $first = false;
                }
                echo ']}';
            }
            fclose($out);
        }, "dartstats.$format", ['Content-Type' => $format === 'csv' ? 'text/csv' : 'application/json']);
    }
}

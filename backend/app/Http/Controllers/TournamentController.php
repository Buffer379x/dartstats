<?php

namespace App\Http\Controllers;

use App\Game\MatchEngine;
use App\Http\ApiError;
use App\Http\Input;
use App\Services\Bots;
use App\Services\Tournaments;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

final class TournamentController extends Controller
{
    private const LATEST = 50;

    /** A league of this size has 120 matches, or twice as many. */
    private const LARGEST = ['knockout' => 32, 'league' => 16];

    /**
     * @return array<mixed>
     */
    public function index(): array
    {
        $u = Auth::user();

        return DB::transaction(fn () => Tournaments::list(Tournaments::visible($u)->orderByDesc('created_at')->orderBy('id')->limit(self::LATEST)->get()));
    }

    /**
     * @return array<string, mixed>
     */
    public function show(string $id): array
    {
        $u = Auth::user();

        // Several queries, one moment.
        return DB::transaction(fn () => Tournaments::resource(Tournaments::visible($u)->where('id', $id)->firstOrFail(), $u));
    }

    /**
     * @return array<string, mixed>
     */
    public function store(): array
    {
        $d = Input::read([
            'id' => Input::UUID,
            'name' => Input::NAME,
            'kind' => 'required|string|in:'.implode(',', Tournaments::KINDS),
            // Two sides and always a winner.
            'config' => 'required|array:mode,format,start,in,out,variant',
            'config.mode' => 'required|string|in:x01,cricket',
            'entrants' => 'required|array|list|min:2|max:'.max(self::LARGEST),
            'entrants.*' => 'array:name,playerIds',
            'entrants.*.name' => 'present|nullable|string|max:100',
            'entrants.*.playerIds' => 'required|array|list|max:4',
            'entrants.*.playerIds.*' => Input::UUID.'|distinct:strict',
            'times' => 'sometimes|required|integer:strict|in:1,2',
            'third' => 'sometimes|required|boolean:strict',
        ]);
        ApiError::ensure(count($d['entrants']) <= self::LARGEST[$d['kind']]);
        $sizes = array_map(fn ($e) => count($e['playerIds']), $d['entrants']);
        ApiError::ensure(count(array_unique($sizes)) === 1, 'invalid_sides');
        MatchEngine::replay($d['config'], array_map(fn ($e) => ['members' => $e['playerIds']], array_slice($d['entrants'], 0, 2)), []);
        $u = Auth::user();

        $create = fn () => DB::transaction(function () use ($d, $u) {
            if (! DB::table('tournaments')->where('id', $d['id'])->exists()) {
                $players = array_merge(...array_column($d['entrants'], 'playerIds'));
                ApiError::ensure(! array_filter($players, Bots::is(...)));
                ApiError::ensure(DB::table('players')->whereIn('id', $players)->whereNull('merged_into_id')->whereNull('archived_at')->lockForUpdate()->count() === count($players));
                DB::table('tournaments')->insert([
                    'id' => $d['id'],
                    'name' => $d['name'],
                    'kind' => $d['kind'],
                    'config' => json_encode($d['config']),
                    'data' => json_encode([
                        'names' => array_column($d['entrants'], 'name'),
                        'times' => $d['times'] ?? 1,
                        'third' => $d['third'] ?? false,
                        'walkovers' => (object) [],
                    ]),
                    'created_by' => $u->id,
                    'created_at' => Input::now(),
                ]);
                foreach ($d['entrants'] as $i => $entrant) {
                    foreach ($entrant['playerIds'] as $j => $player) {
                        DB::table('tournament_players')->insert(['tournament_id' => $d['id'], 'player_id' => $player, 'entrant' => $i, 'position' => $j]);
                    }
                }
            }

            return Tournaments::resource(DB::table('tournaments')->where('id', $d['id'])->where('created_by', $u->id)->firstOrFail(), $u);
        }, 3);
        try {
            return $create();
        } catch (UniqueConstraintViolationException) {
            // The same request, sent twice.
            return $create();
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function walkover(string $id, string $fixture): array
    {
        $d = Input::read([
            'winner' => 'present|nullable|integer:strict|in:0,1',
            'entrants' => 'required|array|list|size:2',
            'entrants.*' => 'present|nullable|integer:strict|min:0',
        ]);

        return $this->manage($id, function ($t, $u) use ($fixture, $d) {
            Tournaments::walkover($t, $fixture, $d['winner'], $d['entrants']);

            return Tournaments::resource(DB::table('tournaments')->where('id', $t->id)->firstOrFail(), $u);
        });
    }

    /** The matches stay. */
    public function destroy(string $id): Response
    {
        $this->manage($id, fn ($t) => Tournaments::delete($t->id));

        return response()->noContent();
    }

    private function manage(string $id, \Closure $change): mixed
    {
        return DB::transaction(function () use ($id, $change) {
            $u = Auth::user();
            $t = Tournaments::visible($u)->where('id', $id)->lockForUpdate()->firstOrFail();
            abort_unless(Tournaments::manages($u, $t), 403);

            return $change($t, $u);
        }, 3);
    }
}

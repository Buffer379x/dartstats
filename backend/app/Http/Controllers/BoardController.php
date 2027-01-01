<?php

namespace App\Http\Controllers;

use App\Http\ApiError;
use App\Http\Input;
use App\Policies\MatchPolicy;
use App\Services\Boards;
use App\Services\Codes;
use App\Services\MatchData;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\Response;

/** Whoever has the code of a board sees it without signing in. Names, rules and score only. */
final class BoardController extends Controller
{
    private const MISSES = 20;

    /**
     * @param  array<string, mixed>  $board
     * @return array<string, mixed>
     */
    private function resource(array $board): array
    {
        return [
            'code' => $board['code'],
            'url' => rtrim(config('app.url'), '/').'/tv#'.$board['code'],
            'expiresAt' => $board['expiresAt'],
            'matchId' => Boards::current($board)?->id,
        ];
    }

    public function show(): Response
    {
        $board = Boards::of(Auth::id());

        return $board === null ? response()->noContent() : response()->json($this->resource($board));
    }

    /**
     * @return array<string, mixed>
     */
    public function store(): array
    {
        $u = Auth::user();
        $m = MatchPolicy::visible($u)->where('id', Input::read(['matchId' => Input::UUID])['matchId'])->firstOrFail();
        abort_unless(MatchPolicy::permissions($u, $m)['score'], 403);

        return $this->resource(Boards::share($u, $m));
    }

    public function destroy(): Response
    {
        Boards::close(Auth::id());

        return response()->noContent();
    }

    /** Public. The code comes in the body, so that it stays out of the logs of the web server. */
    public function view(): Response
    {
        $d = Input::read([
            'code' => Codes::RULE,
            'match' => 'sometimes|'.Input::UUID,
            'revision' => 'required_with:match|integer:strict|min:0',
            'version' => 'required_with:match|integer:strict|min:0',
        ]);
        $misses = 'board-miss:'.request()->ip();
        ApiError::ensure(! RateLimiter::tooManyAttempts($misses, self::MISSES), 'too_many_requests', 429);
        $board = Boards::find($d['code']);
        if ($board === null) {
            ApiError::ensure(RateLimiter::hit($misses) <= self::MISSES, 'too_many_requests', 429);
            abort(404);
        }

        // Several queries, one moment: the score must not be older than the entries next to it.
        return DB::transaction(function () use ($board, $d) {
            $m = Boards::current($board);
            if ($m === null) {
                return response()->json(['match' => null, 'events' => []]);
            }
            $same = ($d['match'] ?? null) === $m->id;
            if ($same && $d['revision'] === $m->revision && $d['version'] === $m->version) {
                return response()->noContent();
            }

            return response()->json([
                'match' => MatchData::board($m),
                'events' => MatchData::outputEvents(MatchData::events($m->id, $same ? $d['version'] : 0)),
            ]);
        });
    }
}

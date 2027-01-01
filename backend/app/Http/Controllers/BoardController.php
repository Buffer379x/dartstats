<?php

namespace App\Http\Controllers;

use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Policies\MatchPolicy;
use App\Services\Codes;
use App\Services\MatchData;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\Response;

/**
 * The scoreboard for a television. Whoever has the code sees it without signing in: the match it was
 * opened for, then every later one started by the same person. Names and score only.
 */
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
        ];
    }

    public function show(): Response
    {
        $board = Codes::of('board', Auth::user());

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
        $shown = ['matchId' => $m->id, 'since' => $m->started_at];
        $open = Codes::of('board', $u);

        return $this->resource($open === null
            ? Codes::create('board', $u, $shown)
            : Codes::change('board', $open['code'], fn ($board) => $shown + $board));
    }

    public function destroy(): Response
    {
        Codes::close('board', Auth::user());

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
        $board = Codes::find('board', $d['code']);
        if ($board === null) {
            RateLimiter::hit($misses);
            abort(404);
        }
        $m = $this->current($board);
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
    }

    /**
     * @param  array<string, mixed>  $board
     */
    private function current(array $board): ?\stdClass
    {
        $later = DB::table('matches')
            ->where('created_by', $board['userId'])
            ->where('status', '!=', 'aborted')
            ->where('started_at', '>', $board['since'])
            ->orderByDesc('started_at')
            ->orderByDesc('id')
            ->first();
        if ($later) {
            return $later;
        }
        $u = User::findOrFail($board['userId']);
        $first = MatchPolicy::visible($u)->where('id', $board['matchId'])->where('status', '!=', 'aborted')->first();

        return $first && MatchPolicy::permissions($u, $first)['score'] ? $first : null;
    }
}

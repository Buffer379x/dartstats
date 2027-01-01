<?php

namespace App\Http\Controllers;

use App\Http\ApiError;
use App\Http\Input;
use App\Policies\MatchPolicy;
use App\Services\Codes;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/** Where players gather before a match. Whoever opened it puts them into the line-up. */
final class LobbyController extends Controller
{
    private const PLAYERS = 32;

    /**
     * @param  array<string, mixed>  $lobby
     * @return array<string, mixed>
     */
    private function resource(array $lobby): array
    {
        $u = Auth::user();
        $players = DB::table('players')->whereIn('id', $lobby['players'])->pluck('name', 'id');
        // The id is announced before the match has been sent.
        $match = $lobby['matchId'] !== null && MatchPolicy::visible($u)->where('id', $lobby['matchId'])->where('created_by', $lobby['userId'])->exists();

        return [
            'code' => $lobby['code'],
            'url' => rtrim(config('app.url'), '/').'/lobby#'.$lobby['code'],
            'expiresAt' => $lobby['expiresAt'],
            'host' => DB::table('players')->where('user_id', $lobby['userId'])->value('name'),
            'isHost' => $lobby['userId'] === $u->id,
            'joined' => in_array($u->profile()->id, $lobby['players'], true),
            'players' => array_values(array_filter(array_map(
                fn ($id) => isset($players[$id]) ? ['playerId' => $id, 'name' => $players[$id]] : null, $lobby['players']))),
            'started' => $lobby['matchId'] !== null,
            'matchId' => $match ? $lobby['matchId'] : null,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function store(): array
    {
        $u = Auth::user();
        $open = Codes::of('lobby', $u);

        return $this->resource($open !== null && $open['matchId'] === null ? $open : Codes::create('lobby', $u, ['players' => [], 'matchId' => null]));
    }

    /**
     * @return array<string, mixed>
     */
    public function show(string $code): array
    {
        $lobby = Codes::find('lobby', $code);
        abort_if($lobby === null, 404);

        return $this->resource($lobby);
    }

    /**
     * @return array<string, mixed>
     */
    public function join(string $code): array
    {
        return $this->resource(Codes::change('lobby', $code, function ($lobby) {
            $id = Auth::user()->profile()->id;
            if ($lobby['userId'] !== Auth::id() && ! in_array($id, $lobby['players'], true)) {
                ApiError::ensure($lobby['matchId'] === null, 'lobby_closed', 409);
                ApiError::ensure(count($lobby['players']) < self::PLAYERS, 'lobby_closed', 409);
                $lobby['players'][] = $id;
            }

            return $lobby;
        }));
    }

    public function leave(string $code): Response
    {
        Codes::change('lobby', $code, function ($lobby) {
            $lobby['players'] = array_values(array_diff($lobby['players'], [Auth::user()->profile()->id]));

            return $lobby;
        });

        return response()->noContent();
    }

    /** Tells those who wait which match it is. */
    public function start(string $code): Response
    {
        $id = Input::read(['matchId' => Input::UUID])['matchId'];
        Codes::change('lobby', $code, function ($lobby) use ($id) {
            abort_unless($lobby['userId'] === Auth::id(), 403);
            ApiError::ensure($lobby['matchId'] === null || $lobby['matchId'] === $id, 'lobby_closed', 409);

            return ['matchId' => $id] + $lobby;
        });

        return response()->noContent();
    }

    public function destroy(): Response
    {
        Codes::close('lobby', Auth::user());

        return response()->noContent();
    }
}

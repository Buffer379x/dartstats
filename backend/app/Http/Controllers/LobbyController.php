<?php

namespace App\Http\Controllers;

use App\Http\ApiError;
use App\Policies\MatchPolicy;
use App\Services\Codes;
use App\Services\Lobbies;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

final class LobbyController extends Controller
{
    /**
     * @param  array<string, mixed>  $lobby
     * @return array<string, mixed>
     */
    private function resource(array $lobby): array
    {
        $u = Auth::user();
        $names = Lobbies::present($lobby);
        $players = [];
        foreach ($names as $id => $name) {
            $players[] = ['playerId' => $id, 'name' => $name];
        }

        return [
            'code' => $lobby['code'],
            'url' => rtrim(config('app.url'), '/').'/lobby#'.$lobby['code'],
            'expiresAt' => $lobby['expiresAt'],
            'host' => DB::table('players')->where('user_id', $lobby['userId'])->value('name'),
            'isHost' => $lobby['userId'] === $u->id,
            'joined' => isset($names[$u->profile()->id]),
            'players' => $players,
            'started' => $lobby['matchId'] !== null,
            'matchId' => $lobby['matchId'] !== null && MatchPolicy::visible($u)->where('id', $lobby['matchId'])->exists() ? $lobby['matchId'] : null,
        ];
    }

    /**
     * @param  \Closure(array<string, mixed>): array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function change(string $code, \Closure $change): array
    {
        $lobby = Codes::find('lobby', $code);
        abort_if($lobby === null, 404);

        return Codes::locked($lobby['userId'], function () use ($code, $change) {
            $lobby = Codes::find('lobby', $code);
            abort_if($lobby === null, 404);
            $lobby = $change($lobby);
            Codes::save('lobby', $lobby);

            return $lobby;
        });
    }

    /**
     * @return array<string, mixed>
     */
    public function store(): array
    {
        return $this->resource(Codes::create('lobby', Auth::id(), ['players' => [], 'matchId' => null]));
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
        return $this->resource($this->change($code, function ($lobby) {
            $me = ['id' => Auth::user()->profile()->id, 'userId' => Auth::id()];
            if ($lobby['userId'] !== $me['userId'] && ! in_array($me, $lobby['players'], true)) {
                ApiError::ensure($lobby['matchId'] === null && count($lobby['players']) < Lobbies::PLAYERS, 'lobby_closed', 409);
                $lobby['players'][] = $me;
            }

            return $lobby;
        }));
    }

    public function leave(string $code): Response
    {
        $this->change($code, function ($lobby) {
            ApiError::ensure($lobby['matchId'] === null, 'lobby_closed', 409);
            $lobby['players'] = array_values(array_filter($lobby['players'], fn ($p) => $p['userId'] !== Auth::id()));

            return $lobby;
        });

        return response()->noContent();
    }
}

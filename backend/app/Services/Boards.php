<?php

namespace App\Services;

use App\Models\User;
use App\Policies\MatchPolicy;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;

/**
 * The scoreboard for a television. An entry holds `matchId`, the match on it, and `since`: only what
 * began after that may take its place. Everybody has one at most, and only the one that
 * board-of names counts: nothing that was stopped comes back.
 */
final class Boards
{
    /** A phone may be a little behind the server. */
    private const CLOCK_SECONDS = 60;

    /** @return array<string, mixed>|null */
    public static function of(int $user): ?array
    {
        $code = Cache::get("board-of:$user");

        return is_string($code) ? Codes::find('board', $code) : null;
    }

    /** @return array<string, mixed>|null */
    public static function find(string $code): ?array
    {
        $board = Codes::find('board', $code);

        return $board !== null && Cache::get("board-of:{$board['userId']}") === $board['code'] ? $board : null;
    }

    public static function close(int $user): void
    {
        Codes::locked('board', $user, function () use ($user) {
            $code = Cache::pull("board-of:$user");
            if (is_string($code)) {
                Codes::forget('board', $code);
            }
        });
    }

    /**
     * @return array<string, mixed>
     */
    public static function share(User $u, \stdClass $match): array
    {
        return Codes::locked('board', $u->id, function () use ($u, $match) {
            $shown = ['matchId' => $match->id, 'since' => now()->subSeconds(self::CLOCK_SECONDS)->format('Y-m-d H:i:s.u')];
            $open = self::of($u->id);
            if ($open === null) {
                $board = Codes::create('board', $u->id, $shown);
                Cache::put("board-of:$u->id", $board['code'], CarbonImmutable::parse($board['expiresAt']));

                return $board;
            }
            Codes::save('board', $shown + $open);

            return $shown + $open;
        });
    }

    /** What was played offline before the board was opened stays private, even if it arrives later. */
    public static function follow(User $u, \stdClass $match): void
    {
        if (self::of($u->id) === null) {
            return;
        }
        Codes::locked('board', $u->id, function () use ($u, $match) {
            $board = self::of($u->id);
            $started = CarbonImmutable::parse($match->started_at)->format('Y-m-d H:i:s.u');
            if ($board !== null && $match->status === 'live' && $started > $board['since']) {
                Codes::save('board', ['matchId' => $match->id, 'since' => $started] + $board);
            }
        });
    }

    /**
     * The match on the board, as long as its owner may score it.
     *
     * @param  array<string, mixed>  $board
     */
    public static function current(array $board): ?\stdClass
    {
        $u = User::find($board['userId']);
        $m = $u ? MatchPolicy::visible($u)->where('id', $board['matchId'])->where('status', '!=', 'aborted')->first() : null;

        return $m && MatchPolicy::permissions($u, $m)['score'] ? $m : null;
    }
}

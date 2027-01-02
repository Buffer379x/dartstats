<?php

namespace App\Http\Controllers;

use App\Http\ApiError;
use App\Http\Input;
use App\Policies\MatchPolicy;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/** What the players of a remote match write to each other. It belongs to the match and goes with it. */
final class MessageController extends Controller
{
    /** In one answer. Whoever gets as many asks for the rest. */
    private const PAGE = 200;

    /** In one match. */
    private const MOST = 2000;

    /**
     * @return list<array<string, mixed>>
     */
    private function after(string $match, int $seq): array
    {
        return DB::table('match_messages as c')
            ->join('players as p', 'p.id', 'c.player_id')
            ->where('c.match_id', $match)
            ->where('c.id', '>', $seq)
            ->orderBy('c.id')
            ->limit(self::PAGE)
            ->get(['c.*', 'p.name'])
            ->map(fn ($c) => [
                'id' => $c->message_id,
                'seq' => $c->id,
                'playerId' => $c->player_id,
                'name' => $c->name,
                'text' => $c->text,
                'sentAt' => Input::iso($c->created_at),
            ])
            ->values()
            ->all();
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function index(string $id): array
    {
        $d = Input::read(['after' => 'sometimes|integer|min:0']);
        abort_unless(MatchPolicy::visible(Auth::user())->where('id', $id)->exists(), 404);

        return $this->after($id, (int) ($d['after'] ?? 0));
    }

    /**
     * The message may have been stored already without the answer arriving. Then it is not stored again.
     *
     * @return array<string, mixed>
     */
    public function store(string $id): array
    {
        $d = Input::read(['id' => Input::UUID, 'text' => 'required|string|max:500']);

        return DB::transaction(function () use ($id, $d) {
            $u = Auth::user();
            // One after the other: whoever asks for everything after a number must not miss a lower one that is stored later.
            $m = MatchPolicy::visible($u)->where('id', $id)->lockForUpdate()->firstOrFail();
            abort_unless(MatchPolicy::permissions($u, $m)['score'], 403);
            ApiError::ensure((bool) $m->remote);
            $me = $u->profile()->id;
            $all = DB::table('match_messages')->where('match_id', $id);
            $old = $all->clone()->where('message_id', $d['id'])->first();
            ApiError::ensure($old === null || ($old->player_id === $me && $old->user_id === $u->id), 'id_conflict', 409);
            if (! $old) {
                ApiError::ensure($all->clone()->count() < self::MOST, 'chat_full', 409);
            }
            $seq = $old->id ?? DB::table('match_messages')->insertGetId([
                'match_id' => $id,
                'message_id' => $d['id'],
                'player_id' => $me,
                'user_id' => $u->id,
                'text' => $d['text'],
                'created_at' => Input::now(),
            ]);

            return $this->after($id, $seq - 1)[0];
        }, 3);
    }
}

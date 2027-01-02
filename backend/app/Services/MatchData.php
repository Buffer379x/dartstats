<?php

namespace App\Services;

use App\Game\MatchEngine;
use App\Http\Input;
use App\Models\User;
use App\Policies\MatchPolicy;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

final class MatchData
{
    /**
     * @param  array<\stdClass>  $matches
     * @return array<mixed>
     */
    public static function page(array $matches, User $user): array
    {
        $members = self::participantQuery()->whereIn('match_id', array_column($matches, 'id'))->get()->groupBy('match_id');

        return array_map(fn ($m) => self::resource($m, $user, 'list', $members[$m->id]->all()), $matches);
    }

    /**
     * The line-up and rules of the latest match this person has started. Not from a tournament, where the next one
     * is chosen there, nor an exercise, and not what does not count for them any more.
     *
     * @return array<string, mixed>|null
     */
    public static function lastSetup(User $user): ?array
    {
        $m = DB::table('matches')
            ->where('created_by', $user->id)
            ->whereNull('tournament_id')
            ->where('demo', false)
            ->where(fn ($q) => $q->where('context', 'match')->orWhere('side_count', '>', 1))
            ->whereNotIn('id', DB::table('match_participants')->select('match_id')->where('player_id', $user->profile()->id)->where('consent', 'declined'))
            ->orderByDesc('started_at')
            ->orderByDesc('id')
            ->first();
        if (! $m) {
            return null;
        }
        $sides = array_map(fn ($name) => ['name' => $name, 'playerIds' => []], json_decode($m->side_names, true));
        foreach (self::participants($m->id) as $p) {
            $sides[$p->side]['playerIds'][] = $p->player_id;
        }

        return [
            'startedAt' => Input::iso($m->started_at),
            'playedAt' => Input::iso($m->finished_at ?? DB::table('match_events')->where('match_id', $m->id)->max('created_at') ?? $m->started_at),
            'config' => json_decode($m->config, true),
            'sides' => $sides,
            'remote' => (bool) $m->remote,
            'ghost' => $m->ghost === null ? null : json_decode($m->ghost, true),
        ];
    }

    private static function participantQuery(): Builder
    {
        return DB::table('match_participants as p')
            ->join('players as a', 'a.id', 'p.player_id')
            ->orderBy('side')
            ->orderBy('position')
            ->leftJoin('users as u', 'u.id', 'a.user_id')
            ->select(['p.*', 'a.name', 'a.user_id', 'u.settings']);
    }

    /** Whether this player wants to look at the darts of a visit once more before it is the turn of the next one. */
    private static function confirms(\stdClass $participant, \stdClass $m): bool
    {
        $when = $participant->settings === null ? 'off' : json_decode($participant->settings, true)['confirmVisits'] ?? User::DEFAULTS['confirmVisits'];

        return $when === 'always' || ($when === 'remote' && $m->remote);
    }

    /** @return list<\stdClass> */
    public static function participants(string $id): array
    {
        return self::participantQuery()->where('match_id', $id)->get()->values()->all();
    }

    /**
     * @return array<mixed>
     */
    public static function sides(string $id): array
    {
        $sides = [];
        foreach (self::participants($id) as $p) {
            $sides[$p->side]['members'][] = $p->id;
        }

        return $sides;
    }

    /**
     * @return array<mixed>
     */
    public static function events(string $id, int $version = 0): array
    {
        return DB::table('match_events')->where('match_id', $id)->where('seq', '>', $version)->orderBy('seq')->get()->map(fn ($e) => [
            'id' => $e->event_id,
            'seq' => $e->seq,
            'type' => $e->type,
            'payload' => json_decode($e->payload, true),
            'createdAt' => Input::iso($e->created_at),
        ])->all();
    }

    /**
     * @param  array<mixed>  $events
     * @return array<mixed>
     */
    public static function outputEvents(array $events): array
    {
        foreach ($events as &$e) {
            if (in_array($e['type'], ['undo', 'stop'], true)) {
                $e['payload'] = (object) [];
            }
        }

        return $events;
    }

    /**
     * @param  array<\stdClass>|null  $participants
     * @return array<mixed>
     */
    public static function resource(\stdClass $m, User $u, string $view = 'meta', ?array $participants = null): array
    {
        $list = $view === 'list';
        $names = json_decode($m->side_names, true);
        $summary = json_decode($m->summary, true);
        $sides = [];
        $consent = null;
        foreach ($participants ?? self::participants($m->id) as $p) {
            $i = $p->side;
            $sides[$i] ??= ['name' => $names[$i], 'members' => []] + ($list ? array_intersect_key($summary[$i], array_flip(['setsWon', 'legsWon', 'points', 'place'])) : []);
            $sides[$i]['members'][] = ['playerId' => $p->player_id, 'name' => $p->name] + ($list ? [] : ['id' => $p->id, 'type' => $p->user_id ? 'user' : (Bots::is($p->player_id) ? 'bot' : 'guest'), 'consent' => $p->consent, 'confirm' => self::confirms($p, $m)]);
            if ($p->user_id === $u->id) {
                $consent = $p->consent;
            }
        }
        $data = [
            'id' => $m->id,
            'revision' => $m->revision,
            'config' => json_decode($m->config, true),
            'context' => $m->context,
            'status' => $m->status,
            'startedAt' => Input::iso($m->started_at),
            'finishedAt' => Input::iso($m->finished_at),
            'winner' => $m->winner_side,
            'sides' => $sides,
        ];
        if ($list) {
            return $data + [
                'myConsent' => $consent,
                'waiting' => MatchWriter::waits($m),
                'invitedBy' => MatchWriter::waits($m) && $consent === 'pending' ? DB::table('players')->where('user_id', $m->created_by)->value('name') : null,
            ];
        }
        $data += [
            'version' => $m->version,
            'leaseEpoch' => $m->lease_epoch,
            // Two people may use the same device. The other one has to take over first.
            'controllerDeviceId' => $m->controller_user_id === $u->id ? $m->controller_device_id : null,
            'controllerName' => $m->controller_user_id ? DB::table('players')->where('user_id', $m->controller_user_id)->value('name') : null,
            'createdBy' => $m->created_by,
            'tournament' => $m->tournament_id === null || ! Tournaments::visible($u)->where('id', $m->tournament_id)->exists() ? null : ['id' => $m->tournament_id, 'fixture' => $m->fixture],
            'remote' => (bool) $m->remote,
            'waiting' => MatchWriter::waits($m),
            'closed' => (bool) $m->closed,
            'rematch' => $m->remote && $m->status === 'finished' ? MatchWriter::rematch($m->id, $u) : null,
            'scorekeepers' => DB::table('match_scorekeepers')->where('match_id', $m->id)->orderBy('id')->pluck('user_id')->all(),
            'permissions' => MatchPolicy::permissions($u, $m),
        ];
        if ($view === 'detail') {
            $data['ghost'] = $m->ghost === null ? null : json_decode($m->ghost, true);
            $data['events'] = self::outputEvents(self::events($m->id));
        }

        return $data;
    }

    /**
     * What anybody with the code of a board may see: no accounts, no player ids.
     *
     * @return array<mixed>
     */
    public static function board(\stdClass $m): array
    {
        $names = json_decode($m->side_names, true);
        $sides = [];
        foreach (self::participants($m->id) as $p) {
            $sides[$p->side] ??= ['name' => $names[$p->side], 'members' => []];
            $sides[$p->side]['members'][] = ['id' => $p->id, 'name' => $p->name];
        }

        return [
            'id' => $m->id,
            'revision' => $m->revision,
            'version' => $m->version,
            'config' => json_decode($m->config, true),
            'status' => $m->status,
            'sides' => $sides,
        ];
    }

    /** An opponent can only be chosen for one player. */
    public static function filter(Builder $query, ?string $player = null, bool $list = false): void
    {
        $d = Input::read([
            'from' => 'sometimes|string',
            'to' => 'sometimes|string',
            'context' => 'sometimes|string|in:match,training',
            'mode' => 'sometimes|string|in:'.implode(',', array_keys(MatchEngine::MODES)),
        ] + ($player === null ? [] : ['opponent' => 'sometimes|'.Input::UUID])
            + ($player === null ? [] : ['equipment' => 'sometimes|'.Input::UUID]) + ($list ? ['status' => 'sometimes|string|in:live,finished,aborted', 'cursor' => 'sometimes|string|max:512', 'counted' => 'sometimes|string|in:1', 'invited' => 'sometimes|string|in:1'] : ['tz' => 'sometimes|string|max:64']));
        foreach (['mode', 'context', 'status'] as $k) {
            if (isset($d[$k])) {
                $query->where('matches.'.$k, $d[$k]);
            }
        }
        foreach (['from' => '>=', 'to' => '<='] as $k => $op) {
            if (isset($d[$k])) {
                $date = $d[$k];
                if (preg_match('/^\d{4}-\d{2}-\d{2}$/D', $date)) {
                    $date .= $k === 'from' ? 'T00:00:00Z' : 'T23:59:59.999999Z';
                }
                $query->where('matches.started_at', $op, Input::date($date, false));
            }
        }
        if (isset($d['equipment'])) {
            // Always the own darts. For somebody else they only choose among the matches against oneself.
            $own = Auth::user()->profile()->id;
            abort_unless($player === $own || ($d['opponent'] ?? null) === $own, 404);
            Equipment::filter($query, Auth::user(), $d['equipment']);
            if ($list) {
                // The list also holds matches of others that were only written down.
                $query->whereExists(fn ($q) => $q->from('match_participants as thrower')->whereColumn('thrower.match_id', 'matches.id')->where('thrower.player_id', $own));
            }
        }
        if (isset($d['invited'])) {
            $query->where('matches.waiting', true)->where('matches.status', 'live')->where('matches.version', 0)
                ->whereExists(fn ($q) => $q->from('match_participants as asked')->whereColumn('asked.match_id', 'matches.id')->where('asked.player_id', $player)->where('asked.consent', 'pending'));
        }
        if (isset($d['opponent'])) {
            // Statistics are visible to others, so a declined participation must not show up there.
            $counted = ! $list || isset($d['counted']);
            $query->whereExists(function ($q) use ($d, $player, $counted) {
                $q->from('match_participants as opponent')
                    ->join('match_participants as own', 'own.match_id', 'opponent.match_id')
                    ->whereColumn('opponent.match_id', 'matches.id')
                    ->where('opponent.player_id', $d['opponent'])
                    ->where('own.player_id', $player)
                    ->whereColumn('own.side', '!=', 'opponent.side')
                    ->when($counted, fn ($q) => $q->where('opponent.consent', 'accepted')->where('own.consent', 'accepted'));
            });
        }
    }
}

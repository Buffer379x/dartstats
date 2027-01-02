<?php

namespace App\Services;

use App\Game\MatchEngine;
use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Policies\MatchPolicy;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;

final class MatchWriter
{
    /**
     * @param  array<mixed>  $d
     */
    public function create(User $u, array $d): \stdClass
    {
        $id = $d['id'];
        $started = Input::date($d['startedAt']);
        // What the match belongs to is not part of it: an older version refuses these, and the client repeats without them.
        $hash = hash('sha256', Input::canonical(Arr::except($d, ['lobby', 'tournament', 'remote', 'invite', 'rematchOf'])));
        // Before any match, like everywhere. Devices that start the same fixture wait here for each other.
        if (isset($d['tournament'])) {
            DB::table('tournaments')->where('id', $d['tournament']['id'])->lockForUpdate()->value('id');
        }
        // Likewise for two devices that begin the same rematch. Only there does everybody have one of their own.
        // By its id alone: a subquery would fix what this transaction sees before the wait is over.
        $before = isset($d['rematchOf']) && ($d['remote'] ?? false)
            ? DB::table('matches')->where('id', $d['rematchOf'])->where('remote', true)->lockForUpdate()->first() : null;
        if ($before && ! MatchPolicy::visible($u)->where('id', $before->id)->exists()) {
            $before = null;
        }
        $old = DB::table('matches')->where('id', $id)->lockForUpdate()->first();
        if ($old) {
            abort_if($old->created_by !== $u->id, 404);
            ApiError::ensure($old->fingerprint === $hash, 'id_conflict', 409);

            return $old;
        }
        // A match played offline may arrive after a guest was archived or merged into an account.
        $target = [];
        $ids = data_get($d, 'sides.*.members.*.playerId');
        foreach ($ids as $playerId) {
            $target[$playerId] = $playerId;
        }
        do {
            // Locked, so that nobody is merged between this and the lines below. Bots may not exist yet.
            $merged = DB::table('players')
                ->whereIn('id', array_filter($target, fn ($playerId) => ! Bots::is($playerId)))
                ->orderBy('id')
                ->lockForUpdate()
                ->pluck('merged_into_id', 'id')
                ->filter();
            $target = array_map(fn ($playerId) => $merged[$playerId] ?? $playerId, $target);
        } while ($merged->isNotEmpty());
        // Two profiles that became one meanwhile cannot both count for it. The one that had its id all along does,
        // the other stays what it was: a guest whose part in this match counts for nobody.
        $kept = array_filter($target, fn ($to, $from) => $to === $from, ARRAY_FILTER_USE_BOTH);
        $declined = [];
        foreach (array_diff_key($target, $kept) as $from => $to) {
            if (in_array($to, $kept, true)) {
                $declined[] = $target[$from] = $from;
            } else {
                $kept[$from] = $to;
            }
        }
        Ghosts::check($d);
        Bots::prepare(array_unique([...$ids, ...array_values($target)]), $d['context']);
        $players = DB::table('players')
            ->whereIn('id', $target)
            ->where(fn ($q) => $q->whereNull('merged_into_id')->orWhereIn('id', $declined))
            ->orderBy('id')
            ->lockForUpdate()
            ->get()
            ->keyBy('id');
        $accounts = User::whereIn('id', $players->pluck('user_id')->filter())->get()->keyBy('id');
        // Everybody enters what they throw themselves. That takes at least two accounts.
        $remote = ($d['remote'] ?? false) && $accounts->count() > 1;
        // Nobody throws before all of them have said that they are there.
        $invited = $remote && ($d['invite'] ?? false);
        $sides = $rows = [];
        foreach ($d['sides'] as $i => $side) {
            foreach ($side['members'] as $j => $member) {
                $p = $players->get($target[$member['playerId']]);
                ApiError::ensure($p !== null);
                $pending = $p->user_id && $p->user_id !== $u->id && ($invited || $accounts[$p->user_id]->settings['consentMode'] === 'confirm');
                $sides[$i]['members'][] = $member['id'];
                $rows[] = [
                    'id' => $member['id'],
                    'match_id' => $id,
                    'player_id' => $p->id,
                    'side' => $i,
                    'position' => $j,
                    'consent' => in_array($p->id, $declined, true) ? 'declined' : ($pending ? 'pending' : 'accepted'),
                ];
            }
        }
        if ($before && $this->players($before->id) !== collect($rows)->pluck('player_id')->sort()->values()->all()) {
            $before = null;
        }
        if ($before) {
            // Whoever begins one holds the lock on the match before, so there is no need to lock this one too.
            if (self::rematch($before->id)) {
                $begun = self::rematch($before->id, $u);
                throw new ApiError('rematch_begun', 409, $begun ? ['rematch' => $begun] : []);
            }
            // Everybody who still looks at its result sees that it goes on.
            DB::table('matches')->where('id', $before->id)->increment('revision');
        }
        $state = MatchEngine::replay($d['config'], $sides, []);
        $link = Tournaments::link($u, $d, array_map(fn ($side) => array_map(fn ($m) => $target[$m['playerId']], $side['members']), $d['sides']));
        DB::table('matches')->insert([
            'id' => $id,
            'fingerprint' => $hash,
            'mode' => $d['config']['mode'],
            'context' => $d['context'],
            'config' => json_encode($d['config']),
            'side_names' => json_encode(array_column($d['sides'], 'name')),
            'side_count' => count($sides),
            'ghost' => isset($d['ghost']) ? json_encode($d['ghost']) : null,
            'remote' => $remote,
            'waiting' => $invited,
            'rematch_of' => $before?->id,
            'status' => 'live',
            'version' => 0,
            'revision' => 1,
            'lease_epoch' => 1,
            'controller_device_id' => $d['deviceId'],
            'controller_user_id' => $u->id,
            'created_by' => $u->id,
            'summary' => json_encode($state['sides']),
            'started_at' => $started,
        ] + $link);
        DB::table('match_participants')->insert($rows);

        return DB::table('matches')->where('id', $id)->firstOrFail();
    }

    /**
     * Whether the match has not begun because somebody still has to say yes. A version from before this can play it
     * without asking and leaves the mark behind, so the mark alone says nothing.
     */
    public static function waits(\stdClass $m): bool
    {
        return $m->waiting && $m->status === 'live' && $m->version === 0;
    }

    /** A guest becomes somebody with an account. Nobody is taken into a match that waits for everybody without having been asked. */
    public static function ask(string $guest, int $user): void
    {
        DB::table('match_participants')
            ->where('player_id', $guest)
            ->whereIn('match_id', DB::table('matches')
                ->select('id')
                ->where('waiting', true)
                ->where('status', 'live')
                ->where('version', 0)
                ->where(fn ($q) => $q->whereNull('created_by')->orWhere('created_by', '!=', $user)))
            ->update(['consent' => 'pending']);
    }

    /** An account goes. What it was invited to or has invited others to can no longer begin. */
    public static function withdraw(int $user, string $player): void
    {
        $waiting = DB::table('matches')
            ->where('waiting', true)
            ->where('status', 'live')
            ->where('version', 0)
            ->where(fn ($q) => $q->where('created_by', $user)
                ->orWhereIn('id', DB::table('match_participants')->select('match_id')->where('player_id', $player)))
            ->orderBy('id')
            ->lockForUpdate()
            ->get();
        foreach ($waiting as $m) {
            DB::table('matches')->where('id', $m->id)->update(['status' => 'aborted', 'waiting' => false, 'revision' => $m->revision + 1]);
            self::giveUpRematch($m);
        }
    }

    /** Somebody has answered the invitation. The match begins with the last yes and is over with the first no. */
    public function answered(\stdClass $m, bool $yes): void
    {
        $open = DB::table('match_participants as p')
            ->join('players as a', 'a.id', 'p.player_id')
            ->where('p.match_id', $m->id)
            ->where('p.consent', 'pending')
            ->whereNotNull('a.user_id')
            ->exists();
        if ($yes && $open) {
            return;
        }
        DB::table('matches')->where('id', $m->id)->update(['waiting' => false] + ($yes ? [] : ['status' => 'aborted']));
        if (! $yes) {
            self::giveUpRematch($m);
        }
    }

    /** @return list<string> */
    private function players(string $match): array
    {
        return DB::table('match_participants')->where('match_id', $match)->pluck('player_id')->sort()->values()->all();
    }

    /** The rematch of a match, if one has begun and was not given up. With a user only if they may see it. */
    public static function rematch(string $match, ?User $u = null): ?string
    {
        return ($u ? MatchPolicy::visible($u) : DB::table('matches'))
            ->where('rematch_of', $match)
            ->where('status', '!=', 'aborted')
            ->orderByDesc('started_at')
            ->value('id');
    }

    /** It is gone, so the match before can have another one. */
    public static function giveUpRematch(\stdClass $m): void
    {
        if ($m->rematch_of !== null) {
            DB::table('matches')->where('id', $m->rematch_of)->increment('revision');
        }
    }

    /**
     * @param  array<mixed>  $d
     */
    public function lease(\stdClass $m, User $u, array $d): void
    {
        if ($m->lease_epoch !== $d['leaseEpoch'] || $m->controller_device_id !== $d['deviceId'] || $m->controller_user_id !== $u->id) {
            $this->conflict('lease_lost', $m, $u);
        }
    }

    /**
     * For a device that takes over only what it has seen: nothing was entered and nobody else has taken over since.
     *
     * @param  array<mixed>  $d
     */
    public function unchanged(\stdClass $m, User $u, array $d): void
    {
        if (($d['version'] ?? $m->version) !== $m->version) {
            $this->conflict('version_conflict', $m, $u);
        }
        if (($d['leaseEpoch'] ?? $m->lease_epoch) !== $m->lease_epoch) {
            $this->conflict('lease_lost', $m, $u);
        }
    }

    private function conflict(string $code, \stdClass $m, User $u): never
    {
        throw new ApiError($code, 409, ['match' => MatchData::resource($m, $u, 'detail')]);
    }

    /**
     * @param  array<mixed>  $d
     */
    public function append(\stdClass $m, User $u, array $d): void
    {
        $stored = MatchData::events($m->id);
        $known = array_column($stored, null, 'id');
        $seen = [];
        $new = [];
        $skipped = 0;
        foreach ($d['events'] as $e) {
            ApiError::ensure(! isset($seen[$e['id']]), 'id_conflict', 409);
            $seen[$e['id']] = true;
            if (isset($known[$e['id']])) {
                // Times are left out: they may have been corrected when the event was stored.
                $same = Input::canonical(Arr::only($known[$e['id']], ['type', 'payload'])) === Input::canonical(Arr::only($e, ['type', 'payload']));
                ApiError::ensure(! $new && $same, 'id_conflict', 409);
                $skipped++;
            } else {
                $new[] = $e;
            }
        }
        if (! $new) {
            return;
        }
        $this->lease($m, $u, $d);
        if ($m->version !== $d['baseVersion'] + $skipped) {
            $this->conflict('version_conflict', $m, $u);
        }
        ApiError::ensure($m->status !== 'aborted', 'match_closed', 409);
        ApiError::ensure(! self::waits($m), 'match_waiting', 409);
        if ($m->status === 'finished') {
            $expired = $m->finished_at < now()->subDay()->format('Y-m-d H:i:s.u');
            // An undo may reopen the match for visits later in the same batch; the replay below checks them.
            $correction = in_array($new[0]['type'], ['undo', 'amend'], true);
            ApiError::ensure($correction && (! $expired || $u->role === 'admin'), 'match_closed', 409);
        }
        $state = MatchEngine::replay(json_decode($m->config, true), MatchData::sides($m->id), [...$stored, ...$new]);
        $seq = $m->version;
        $rows = [];
        foreach ($new as $event) {
            $rows[] = [
                'match_id' => $m->id,
                'seq' => ++$seq,
                'event_id' => $event['id'],
                'type' => $event['type'],
                'payload' => json_encode($event['payload']),
                'device_id' => $d['deviceId'],
                'user_id' => $u->id,
                'created_at' => Input::date($event['createdAt']),
            ];
        }
        foreach (array_chunk($rows, 100) as $chunk) {
            DB::table('match_events')->insert($chunk);
        }
        $finished = $state['status'] === 'finished';
        // Corrections alone leave the end where it was. Taken back or played on, the match ends anew.
        $endedBefore = array_diff(array_column($new, 'type'), ['amend']) ? null : $m->finished_at;
        $values = [
            'version' => $seq,
            'revision' => $m->revision + 1,
            'summary' => json_encode($state['sides']),
            'status' => $state['status'],
            'winner_side' => $state['winner'],
            'finished_at' => $finished ? ($endedBefore ?? $rows[count($rows) - 1]['created_at']) : null,
            'closed' => $finished && $endedBefore && $m->closed,
        ];
        DB::table('matches')->where('id', $m->id)->update($values);
        if ($finished || $m->status === 'finished') {
            Projection::replace($m, $state);
        }
    }
}

<?php

namespace App\Services;

use App\Game\MatchEngine;
use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;

final class MatchWriter
{
    /**
     * @param  array<mixed>  $d
     * @param  array<string, int>  $agreed  Accounts that have agreed to this match already, by profile.
     */
    public function create(User $u, array $d, array $agreed = []): \stdClass
    {
        $id = $d['id'];
        $started = Input::date($d['startedAt']);
        // What the match belongs to is not part of it: an older version refuses these, and the client repeats without them.
        $hash = hash('sha256', Input::canonical(Arr::except($d, ['lobby', 'tournament', 'remote'])));
        // Before any match, like everywhere. Devices that start the same fixture wait here for each other.
        if (isset($d['tournament'])) {
            DB::table('tournaments')->where('id', $d['tournament']['id'])->lockForUpdate()->value('id');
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
            $merged = DB::table('players')->whereIn('id', $target)->whereNotNull('merged_into_id')->pluck('merged_into_id', 'id');
            $target = array_map(fn ($playerId) => $merged[$playerId] ?? $playerId, $target);
        } while ($merged->isNotEmpty());
        ApiError::ensure(count(array_unique($target)) === count($ids));
        Ghosts::check($d);
        Bots::prepare(array_unique([...$ids, ...array_values($target)]), $d['context']);
        $players = DB::table('players')
            ->whereIn('id', $target)
            ->whereNull('merged_into_id')
            ->orderBy('id')
            ->lockForUpdate()
            ->get()
            ->keyBy('id');
        $accounts = User::whereIn('id', $players->pluck('user_id')->filter())->get()->keyBy('id');
        $sides = $rows = [];
        foreach ($d['sides'] as $i => $side) {
            foreach ($side['members'] as $j => $member) {
                $p = $players->get($target[$member['playerId']]);
                ApiError::ensure($p !== null);
                $pending = $p->user_id && $p->user_id !== $u->id && $accounts[$p->user_id]->settings['consentMode'] === 'confirm'
                    && ($agreed[$p->id] ?? null) !== $p->user_id;
                $sides[$i]['members'][] = $member['id'];
                $rows[] = [
                    'id' => $member['id'],
                    'match_id' => $id,
                    'player_id' => $p->id,
                    'side' => $i,
                    'position' => $j,
                    'consent' => $pending ? 'pending' : 'accepted',
                ];
            }
        }
        // Everybody enters what they throw themselves. That takes at least two accounts.
        $remote = ($d['remote'] ?? false) && $accounts->count() > 1;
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
        if ($remote) {
            DB::table('match_scorekeepers')->insert($accounts->keys()->reject($u->id)->map(fn ($user) => ['match_id' => $id, 'user_id' => $user])->values()->all());
        }

        return DB::table('matches')->where('id', $id)->firstOrFail();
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
        ];
        DB::table('matches')->where('id', $m->id)->update($values);
        if ($finished || $m->status === 'finished') {
            Projection::replace($m, $state);
        }
    }
}

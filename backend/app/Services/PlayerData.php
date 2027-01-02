<?php

namespace App\Services;

use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/** Merging profiles and emptying them. None of it can be taken back in the app. */
final class PlayerData
{
    /** The open requests to take over a guest that this person made or may decide. */
    public static function claims(User $u): Builder
    {
        $q = DB::table('player_claims as c')
            ->join('players as g', 'g.id', 'c.guest_id')
            ->join('players as u', 'u.user_id', 'c.user_id')
            ->whereNull('g.user_id')
            ->whereNull('g.merged_into_id')
            ->where('c.status', 'pending')
            ->select('c.*', 'g.name as guest', 'g.created_by', 'u.name as claimant', 'u.id as target');
        if ($u->role !== 'admin') {
            $q->where(fn ($b) => $b->where('g.created_by', $u->id)->orWhere('c.user_id', $u->id));
        }

        return $q;
    }

    /**
     * Profiles nobody else can change until the transaction ends. Always in this order: a
     * registration takes the invitation before the guest too.
     *
     * @param  list<string>  $ids
     * @return Collection<string, \stdClass>
     */
    public static function lock(array $ids): Collection
    {
        abort_if((bool) array_filter($ids, Bots::is(...)), 404);
        DB::table('invitations')->whereIn('guest_player_id', $ids)->orderBy('id')->lockForUpdate()->get(['id']);
        $players = DB::table('players')
            ->whereIn('id', $ids)
            ->whereNull('merged_into_id')
            ->orderBy('id')
            ->lockForUpdate()
            ->get()
            ->keyBy('id');
        abort_unless($players->count() === count($ids), 404);

        return $players;
    }

    /**
     * Everything the guest has played belongs to the other profile from now on. Unless its owner
     * asked for it, their setting decides whether that counts right away.
     */
    public static function merge(string $guest, string $target, bool $asked = false): void
    {
        DB::transaction(function () use ($guest, $target, $asked) {
            $players = self::lock([$guest, $target]);
            ApiError::ensure($players[$guest]->user_id === null);
            $played = DB::table('match_participants')->where('player_id', $guest);
            $conflict = $played->clone()
                ->whereIn('match_id', DB::table('match_participants')->select('match_id')->where('player_id', $target))
                ->exists();
            $entered = DB::table('tournament_players')->where('player_id', $guest);
            $conflict = $conflict || $entered->clone()
                ->whereIn('tournament_id', DB::table('tournament_players')->select('tournament_id')->where('player_id', $target))
                ->exists();
            ApiError::ensure(! $conflict, 'claim_conflict', 409);
            // Before the matches, in the same order as Tournaments::load.
            $entered->update(['player_id' => $target]);
            Accounts::changed($guest);
            $owner = User::find($players[$target]->user_id);
            if (! $asked && $owner && $owner->id !== Auth::id() && $owner->settings['consentMode'] === 'confirm') {
                $played->clone()->where('consent', 'accepted')->update(['consent' => 'pending']);
            }
            if ($owner) {
                MatchWriter::ask($guest, $owner->id);
            }
            $played->update(['player_id' => $target]);
            DB::table('match_messages')->where('player_id', $guest)->update(['player_id' => $target]);
            DB::table('players')->where('id', $guest)->update(['merged_into_id' => $target]);
            DB::table('invitations')->where('guest_player_id', $guest)->whereNull('used_at')->delete();
            DB::table('player_claims')
                ->where('guest_id', $guest)
                ->where('status', 'pending')
                ->update(['status' => 'rejected', 'decided_at' => Input::now(), 'decided_by' => Auth::id()]);
        }, 3);
    }

    /**
     * Empties the statistics of one player. What they played alone or against a bot is deleted. A match with others
     * stays for the others and no longer counts for this player. Running matches are left alone.
     */
    public static function reset(string $player): void
    {
        DB::transaction(function () use ($player) {
            $ids = DB::table('matches')
                ->where('status', '!=', 'live')
                ->whereIn('id', DB::table('match_participants')->select('match_id')->where('player_id', $player))
                ->orderBy('id')
                ->lockForUpdate()
                ->pluck('id');
            foreach ($ids->chunk(200) as $chunk) {
                $shared = DB::table('match_participants')
                    ->whereIn('match_id', $chunk)
                    ->where('player_id', '!=', $player)
                    ->whereNotIn('player_id', DB::table('players')->select('id')->whereIn('id', Bots::ids())->whereNull('user_id'))
                    ->distinct()
                    ->pluck('match_id');
                DB::table('match_messages')->whereIn('match_id', $chunk->diff($shared))->delete();
                DB::table('matches')->whereIn('id', $chunk->diff($shared))->delete();
                DB::table('match_participants')->whereIn('match_id', $shared)->where('player_id', $player)->update(['consent' => 'declined']);
                DB::table('matches')->whereIn('id', $shared)->increment('revision');
            }
            // A ghost in a match with others holds copies of what was thrown.
            $user = DB::table('players')->where('id', $player)->value('user_id');
            if ($user) {
                DB::table('matches')
                    ->where('created_by', $user)
                    ->where('status', '!=', 'live')
                    ->whereNotNull('ghost')
                    ->update(['ghost' => null]);
            }
        }, 3);
    }

    /**
     * Deletes all matches and tournaments of everybody, on request the guests too, and with them all accounts but
     * one. Settings and backups stay. Nothing is deleted that the backup may not contain.
     */
    public static function resetAll(bool $guests, \Closure $backup, ?User $last = null): void
    {
        ApiError::ensure($guests || ! $last);
        $present = fn (bool $lock = false) => [
            // Before the matches, like everywhere.
            DB::table('tournaments')->orderBy('id')->when($lock, fn ($q) => $q->lockForUpdate())->pluck('data', 'id')->all(),
            DB::table('matches')->orderBy('id')->when($lock, fn ($q) => $q->lockForUpdate())->pluck('revision', 'id')->all(),
            // A message does not change its match. One with a lower number may be stored after one with a higher.
            [DB::table('match_messages')->count(), DB::table('match_messages')->max('id')],
            // Everything about the guests that goes with them, in the order of lock().
            $guests ? json_encode(array_map(fn ($q) => $q->orderBy('id')->when($lock, fn ($q) => $q->lockForUpdate())->get(), [
                DB::table('invitations')->whereNotNull('guest_player_id'),
                DB::table('players')->whereNull('user_id'),
                DB::table('player_claims'),
            ])) : '',
            // Signing in and out changes nothing that matters.
            $last ? json_encode([
                DB::table('users')->orderBy('id')->when($lock, fn ($q) => $q->lockForUpdate())->get(['id', 'username', 'role', 'is_active', 'settings']),
                DB::table('players')->whereNotNull('user_id')->orderBy('id')->when($lock, fn ($q) => $q->lockForUpdate())->get(),
                DB::table('equipment')->orderBy('id')->when($lock, fn ($q) => $q->lockForUpdate())->get(),
            ]) : '',
        ];
        $saved = $present();
        $backup();
        DB::transaction(function () use ($guests, $last, $present, $saved) {
            ApiError::ensure($present(true) === $saved, 'data_changed', 409);
            // Blocked just before that. Nobody would be left to let anybody in.
            ApiError::ensure(! $last || User::whereKey($last->id)->where('role', 'admin')->where('is_active', true)->exists(), 'data_changed', 409);
            // Participants, events and statistics go with their match.
            DB::table('match_messages')->delete();
            DB::table('matches')->delete();
            DB::table('tournaments')->delete();
            foreach ($last ? User::where('id', '!=', $last->id)->orderBy('id')->get() : [] as $user) {
                Accounts::revoke($user);
                // A link they have given to somebody would open the door again.
                DB::table('invitations')->where('created_by', $user->id)->whereNull('used_at')->delete();
                // What is left is a guest, and goes with them.
                Accounts::delete($user);
            }
            if (! $guests) {
                return;
            }
            $all = DB::table('players')->select('id')->whereNull('user_id');
            DB::table('player_claims')->whereIn('guest_id', $all)->delete();
            DB::table('invitations')->whereIn('guest_player_id', $all)->delete();
            DB::table('players')->whereNotNull('merged_into_id')->update(['merged_into_id' => null]);
            DB::table('players')->whereNull('user_id')->delete();
        }, 3);
    }
}

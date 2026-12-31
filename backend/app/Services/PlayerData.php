<?php

namespace App\Services;

use App\Http\ApiError;
use App\Http\Input;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/** Merging profiles and emptying them. None of it can be taken back in the app. */
final class PlayerData
{
    /** Everything the guest has played belongs to the other profile from now on. */
    public static function merge(string $guest, string $target): void
    {
        DB::transaction(function () use ($guest, $target) {
            // In a fixed order, so that two merges in opposite directions do not wait for each other.
            $players = DB::table('players')
                ->whereIn('id', [$guest, $target])
                ->whereNull('merged_into_id')
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');
            abort_unless($players->count() === 2, 404);
            ApiError::ensure($players[$guest]->user_id === null);
            $played = DB::table('match_participants')->where('player_id', $guest);
            $conflict = $played->clone()
                ->whereIn('match_id', DB::table('match_participants')->select('match_id')->where('player_id', $target))
                ->exists();
            ApiError::ensure(! $conflict, 'claim_conflict', 409);
            Accounts::changed($guest);
            $played->update(['player_id' => $target]);
            DB::table('players')->where('id', $guest)->update(['merged_into_id' => $target]);
            DB::table('invitations')->where('guest_player_id', $guest)->whereNull('used_at')->delete();
            DB::table('player_claims')
                ->where('guest_id', $guest)
                ->where('status', 'pending')
                ->update(['status' => 'rejected', 'decided_at' => Input::now(), 'decided_by' => Auth::id()]);
        }, 3);
    }

    /**
     * Empties the statistics of one player. What they played alone is deleted. A match with others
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
                    ->distinct()
                    ->pluck('match_id');
                DB::table('matches')->whereIn('id', $chunk->diff($shared))->delete();
                DB::table('match_participants')->whereIn('match_id', $shared)->where('player_id', $player)->update(['consent' => 'declined']);
                DB::table('matches')->whereIn('id', $shared)->increment('revision');
            }
        }, 3);
    }

    /** Deletes all matches of everybody, on request the guests too. Accounts, settings and backups stay. */
    public static function resetAll(bool $guests): void
    {
        DB::transaction(function () use ($guests) {
            // Participants, events and statistics go with their match.
            DB::table('matches')->delete();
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

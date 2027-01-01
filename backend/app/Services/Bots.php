<?php

namespace App\Services;

use App\Http\ApiError;
use Illuminate\Support\Facades\DB;

/**
 * The computer opponents, one profile for each strength and one for the ghost. Their ids are fixed, so a device can use
 * them offline. A profile is stored with the first match that needs it. The device that scores also
 * throws for the bot, to the server its visits are like any others.
 */
final class Bots
{
    const LEVELS = 10;

    /** Same as in frontend/src/match/bots.ts. */
    const ID = 'b0700000-0000-4000-8000-0000000000%02d';

    /** Throws legs somebody has played before, see Ghosts. */
    const GHOST = 'b0700000-0000-4000-8000-000000000099';

    /** @return list<string> */
    public static function ids(): array
    {
        return [...array_map(fn ($level) => sprintf(self::ID, $level), range(1, self::LEVELS)), self::GHOST];
    }

    public static function is(string $player): bool
    {
        return in_array(strtolower($player), self::ids(), true);
    }

    /**
     * Stores the profiles of the bots among these players.
     *
     * @param  array<string>  $players
     */
    public static function prepare(array $players, string $context): void
    {
        $bots = array_values(array_intersect($players, self::ids()));
        if (! $bots) {
            return;
        }
        // Beating a bot says nothing about how somebody does against people. And somebody has to play.
        ApiError::ensure($context === 'training' && count($bots) < count($players));
        $known = DB::table('players')->whereIn('id', $bots)->get();
        // Older versions took a bot for a guest and let somebody have it. They must not see these matches.
        ApiError::ensure($known->every(fn ($p) => ! $p->user_id && ! $p->created_by && ! $p->merged_into_id), 'id_conflict', 409);
        // Always in the same order. If another match was faster, the caller starts over and sees its rows.
        sort($bots);
        foreach (array_diff($bots, $known->pluck('id')->all()) as $id) {
            DB::table('players')->insert(['id' => $id, 'name' => $id === self::GHOST ? 'Ghost' : 'Dart Bot '.(int) substr($id, -2)]);
        }
    }
}

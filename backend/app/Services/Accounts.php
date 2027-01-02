<?php

namespace App\Services;

use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

final class Accounts
{
    /**
     * @param  array<mixed>  $data
     */
    public static function create(array $data, string $role, ?string $guest = null): User
    {
        return DB::transaction(function () use ($data, $role, $guest) {
            $username = strtolower($data['username']);
            ApiError::ensure(! User::where('username', $username)->exists());
            $user = User::forceCreate([
                'username' => $username,
                'password' => Hash::make($data['password']),
                'settings' => ['locale' => $data['locale'] ?? 'de'] + User::DEFAULTS,
                'offline_salt' => Str::random(48),
                'role' => $role,
                'is_active' => true,
            ]);
            $values = ['user_id' => $user->id, 'name' => $data['name']];
            if (! $guest) {
                DB::table('players')->insert($values + ['id' => (string) Str::uuid(), 'created_by' => $user->id]);
            } else {
                $p = DB::table('players')
                    ->where('id', $guest)
                    ->whereNull('user_id')
                    ->whereNull('merged_into_id')
                    ->whereNull('archived_at');
                abort_unless($p->clone()->lockForUpdate()->first() !== null, 404);
                $p->update($values);
                DB::table('invitations')->where('guest_player_id', $guest)->whereNull('used_at')->delete();
                DB::table('player_claims')
                    ->where('guest_id', $guest)
                    ->where('status', 'pending')
                    ->update(['status' => 'rejected', 'decided_at' => Input::now()]);
                self::changed($guest);
                MatchWriter::ask($guest, $user->id);
            }

            return $user;
        });
    }

    public static function changed(string $id): void
    {
        DB::table('matches')
            ->whereIn('id', DB::table('match_participants')
                ->select('match_id')
                ->where('player_id', $id))
            ->increment('revision');
    }

    public static function revoke(User $u, ?string $password = null, bool $keep = false): void
    {
        DB::table('sessions')->where('user_id', $u->id)->when($keep, fn ($q) => $q->where('id', '!=', session()->getId()))->delete();
        DB::table('invitations')->where('user_id', $u->id)->whereNull('used_at')->update(['used_at' => Input::now()]);
        $u->remember_token = Str::random(60);
        if ($password !== null) {
            $u->password = Hash::make($password);
        }
        $u->save();
    }
}

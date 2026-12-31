<?php

namespace App\Http\Controllers;

use App\Http\Access;
use App\Http\Input;
use App\Models\User;
use App\Services\Accounts;
use App\Services\Bots;
use App\Services\Settings;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

final class LinkController extends Controller
{
    private function lookup(string $token, ?string $kind = null): \stdClass
    {
        $q = DB::table('invitations')
            ->where('token_hash', hash('sha256', $token))
            ->whereNull('used_at')
            ->where('expires_at', '>', Input::now());
        if ($kind) {
            $q->where('kind', $kind)->lockForUpdate();
        }
        $link = $q->firstOrFail();
        // A link is worth only as much as its issuer may still do.
        $issuer = User::where('is_active', true)->findOrFail($link->created_by);
        abort_unless($issuer->role === 'admin' || ($link->kind === 'register' && $link->role === 'user' && Settings::get()['membersMayInvite']), 404);
        if ($link->kind === 'register') {
            abort_unless(Settings::get()['invitationsEnabled'], 404);
        }
        if ($link->guest_player_id) {
            abort_if(Bots::is($link->guest_player_id), 404);
            $link->guestName = DB::table('players')
                ->whereNull('merged_into_id')
                ->whereNull('user_id')
                ->whereNull('archived_at')
                ->where('id', $link->guest_player_id)
                ->when($issuer->role !== 'admin', fn ($q) => $q->where('created_by', $issuer->id))
                ->firstOrFail()->name;
        }

        return $link;
    }

    /**
     * @return array<mixed>
     */
    public function inspect(): array
    {
        $l = $this->lookup(Input::read(['token' => 'required|string|max:256'])['token']);

        return ['kind' => $l->kind, 'guestName' => $l->guestName ?? null, 'expiresAt' => Input::iso($l->expires_at)];
    }

    /**
     * @return array<mixed>
     */
    public function register(SessionController $sessions): array
    {
        $d = Input::read([
            'token' => 'required|string|max:256',
            'username' => Input::USERNAME,
            'password' => Input::PASSWORD,
            'locale' => 'required|string|in:de,en',
            'name' => Input::NAME,
        ]);
        $user = DB::transaction(function () use ($d) {
            $l = $this->lookup($d['token'], 'register');
            DB::table('invitations')->where('id', $l->id)->update(['used_at' => Input::now()]);

            return Accounts::create($d, $l->role, $l->guest_player_id);
        });

        return $sessions->signIn($user);
    }

    public function reset(): Response
    {
        $d = Input::read(['token' => 'required|string|max:256', 'password' => Input::PASSWORD]);
        DB::transaction(function () use ($d) {
            $l = $this->lookup($d['token'], 'password_reset');
            $u = User::where('is_active', true)->lockForUpdate()->findOrFail($l->user_id);
            Accounts::revoke($u, $d['password']);
            if (Auth::id() === $u->id) {
                Auth::logout();
                request()->session()->invalidate();
            }
        });

        return response()->noContent();
    }

    private function allowed(): bool
    {
        $admin = Auth::user()->role === 'admin';
        abort_unless($admin || Settings::get()['membersMayInvite'], 403);

        return $admin;
    }

    /**
     * @return array<mixed>
     */
    public function index(): array
    {
        $admin = $this->allowed();

        return DB::table('invitations as i')
            ->leftJoin('players as p', 'p.id', 'i.guest_player_id')
            ->where('i.kind', 'register')
            ->when(! $admin, fn ($q) => $q->where('i.created_by', Auth::id()))
            ->orderByDesc('i.id')
            ->get(['i.*', 'p.name'])
            ->map(fn ($l) => [
                'id' => $l->id,
                'role' => $l->role,
                'guest' => $l->guest_player_id ? ['id' => $l->guest_player_id, 'name' => $l->name] : null,
                'createdAt' => Input::iso($l->created_at),
                'expiresAt' => Input::iso($l->expires_at),
                'usedAt' => Input::iso($l->used_at),
            ])->all();
    }

    public function destroy(int $id): Response
    {
        $admin = $this->allowed();
        abort_unless(DB::table('invitations')
            ->where('id', $id)
            ->where('kind', 'register')
            ->when(! $admin, fn ($q) => $q->where('created_by', Auth::id()))
            ->delete() > 0, 404);

        return response()->noContent();
    }

    /**
     * @return array<mixed>
     */
    public function store(): array
    {
        $admin = $this->allowed();
        abort_unless(Settings::get()['invitationsEnabled'], 403);
        $d = Input::read([
            'role' => 'sometimes|string|in:admin,user',
            'guestPlayerId' => 'nullable|string|uuid|lowercase',
            'expiresInDays' => 'sometimes|integer:strict|min:1|max:365',
        ]);
        $role = $d['role'] ?? 'user';
        $guest = $d['guestPlayerId'] ?? null;
        abort_if(! $admin && $role !== 'user', 403);
        if ($role === 'admin') {
            Access::confirmed();
        }
        if ($guest) {
            abort_if(Bots::is($guest), 404);
            $p = DB::table('players')
                ->where('id', $guest)
                ->whereNull('user_id')
                ->whereNull('merged_into_id')
                ->whereNull('archived_at')
                ->firstOrFail();
            abort_if(! $admin && $p->created_by !== Auth::id(), 403);
        }

        return $this->make($role, $guest, null, $d['expiresInDays'] ?? 7);
    }

    /**
     * @return array<mixed>
     */
    public function resetLink(int $id): array
    {
        Access::confirmed();
        $u = User::where('is_active', true)->findOrFail($id);

        return $this->make($u->role, null, $id, 1);
    }

    /**
     * @return array<mixed>
     */
    private function make(string $role, ?string $guest, ?int $user, int $days): array
    {
        $token = Str::random(64);
        $expires = now()->addDays($days);
        DB::table('invitations')->insert([
            'kind' => $user ? 'password_reset' : 'register',
            'token_hash' => hash('sha256', $token),
            'created_by' => Auth::id(),
            'role' => $role,
            'guest_player_id' => $guest,
            'user_id' => $user,
            'created_at' => Input::now(),
            'expires_at' => $expires->format('Y-m-d H:i:s.u'),
        ]);

        return ['url' => rtrim(config('app.url'), '/').'/join#'.$token, 'expiresAt' => $expires->toISOString()];
    }
}

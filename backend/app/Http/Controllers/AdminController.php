<?php

namespace App\Http\Controllers;

use App\Http\Access;
use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Services\Accounts;
use App\Services\Backups;
use App\Services\PlayerData;
use App\Services\Settings;
use App\Services\TestData;
use App\Services\Updater;
use App\Services\UpdateStatus;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

final class AdminController extends Controller
{
    /**
     * @return array<mixed>
     */
    private function resource(User $user, ?string $name = null): array
    {
        return [
            'id' => $user->id,
            'username' => $user->username,
            'name' => $name ?? $user->profile()->name,
            'role' => $user->role,
            'active' => $user->is_active,
            'lastLoginAt' => $user->last_login_at?->toISOString(),
            'createdAt' => $user->created_at?->toISOString(),
        ];
    }

    /**
     * @return array<mixed>
     */
    public function users(): array
    {
        $names = DB::table('players')->whereNotNull('user_id')->pluck('name', 'user_id');

        return User::orderBy('username')->get()->map(fn (User $user) => $this->resource($user, $names[$user->id]))->all();
    }

    /**
     * @return array<mixed>
     */
    public function update(int $id): array
    {
        $d = Input::read(['role' => 'sometimes|string|in:admin,user', 'active' => 'sometimes|boolean:strict']);
        if (isset($d['role'])) {
            Access::confirmed();
        }

        return $this->edit($id, $d, false);
    }

    public function destroy(int $id): Response
    {
        Access::confirmed();
        $this->edit($id, [], true);

        return response()->noContent();
    }

    /**
     * @param  array<mixed>  $d
     * @return array<mixed>
     */
    private function edit(int $id, array $d, bool $delete): array
    {
        return DB::transaction(function () use ($id, $d, $delete) {
            $admins = User::where('role', 'admin')->where('is_active', true)->orderBy('id')->lockForUpdate()->get();
            $user = User::lockForUpdate()->findOrFail($id);
            $user->role = $d['role'] ?? $user->role;
            $user->is_active = $d['active'] ?? $user->is_active;
            ApiError::ensure(! $admins->contains('id', $id) || $admins->count() > 1 || (! $delete && $user->role === 'admin' && $user->is_active));
            if (! $user->is_active || $delete) {
                Accounts::revoke($user);
            }
            // Open links must not outlive the authority of the person who issued them.
            $links = DB::table('invitations')->where('created_by', $id)->whereNull('used_at');
            if (! $user->is_active || $delete) {
                $links->delete();
            } elseif ($user->role !== 'admin') {
                $links->where(fn ($q) => $q->where('role', 'admin')->orWhere('kind', 'password_reset'))->delete();
            }
            if ($delete) {
                Accounts::delete($user);

                return [];
            }
            $user->save();

            return $this->resource($user);
        }, 3);
    }

    /**
     * @return array<mixed>
     */
    public function settings(): array
    {
        return Settings::get();
    }

    /**
     * @return array<mixed>
     */
    public function save(): array
    {
        return Settings::save(Input::read([
            'invitationsEnabled' => 'sometimes|required|boolean:strict',
            'membersMayInvite' => 'sometimes|required|boolean:strict',
            'automaticBackups' => 'sometimes|required|boolean:strict',
            'backupKeepDays' => 'sometimes|required|integer:strict|min:1|max:3650',
        ]));
    }

    /**
     * @return array<mixed>
     */
    public function updates(UpdateStatus $updates): array
    {
        return $updates->get();
    }

    /**
     * @return array<mixed>
     */
    public function check(UpdateStatus $updates): array
    {
        return $updates->get(true);
    }

    /** The backup comes first. Without it nothing is deleted. */
    public function reset(Backups $backups): Response
    {
        Access::confirmed();
        $d = Input::read(['guests' => 'required|boolean:strict', 'accounts' => 'sometimes|required|boolean:strict']);
        PlayerData::resetAll($d['guests'], fn () => $backups->create('pre-reset'), ($d['accounts'] ?? false) ? Auth::user() : null);

        return response()->noContent();
    }

    /**
     * How much of it there is.
     *
     * @return array<string, int>
     */
    public function testData(): array
    {
        Access::confirmed();

        return TestData::count();
    }

    /**
     * One part of it. The host ends what takes long, so the app asks for one after the other.
     *
     * @return array<string, int>
     */
    public function invent(TestData $data): array
    {
        Access::confirmed();
        $d = Input::read(['part' => 'required|string|in:matches,knockout,league', 'name' => 'sometimes|'.Input::NAME]);
        ApiError::ensure($d['part'] === 'matches' || isset($d['name']));
        $d['part'] === 'matches' ? $data->matches(Auth::user()) : $data->tournament(Auth::user(), $d['part'], $d['name']);

        return TestData::count();
    }

    public function clear(): Response
    {
        Access::confirmed();
        TestData::clear();

        return response()->noContent();
    }

    /** Answers as soon as the package is checked. The switch follows after the response. */
    public function install(Updater $updater): Response
    {
        Access::confirmed();
        $updater->install(Input::read(['version' => ['required', 'string', 'regex:'.Updater::VERSION]])['version']);

        return response()->json(['version' => request('version')], 202);
    }

    /** Answers before the switch, like install. */
    public function rollback(Updater $updater): Response
    {
        Access::confirmed();
        $version = Input::read(['version' => ['required', 'string', 'regex:'.Updater::VERSION]])['version'];
        $updater->goBack($version);

        return response()->json(['version' => $version], 202);
    }
}

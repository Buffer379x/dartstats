<?php

namespace App\Http\Controllers;

use App\Game\MatchEngine;
use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Services\Accounts;
use App\Services\Pulse;
use App\Services\UpdateStatus;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Timebox;
use Symfony\Component\HttpFoundation\Response;

final class SessionController extends Controller
{
    public function health(): Response
    {
        try {
            $m = app('migrator');
            $ok = ! array_diff(array_keys($m->getMigrationFiles(database_path('migrations'))), $m->getRepository()->getRan());
        } catch (\Throwable) {
            $ok = false;
        }

        return response()->json(['status' => $ok ? 'ok' : 'error', 'version' => UpdateStatus::installed()['version']], $ok ? 200 : 503);
    }

    /**
     * @return array<mixed>
     */
    public function session(): array
    {
        $user = Auth::user();
        $offlineKey = null;
        if ($user) {
            $label = "dartstats:offline:v1:{$user->id}:{$user->offline_salt}";
            $offlineKey = base64_encode(hash_hmac('sha256', $label, app('encrypter')->getKey(), true));
        }

        return [
            'user' => $user?->me(),
            'offlineKey' => $offlineKey,
            'sessionLifetimeMinutes' => config('session.lifetime'),
            'version' => UpdateStatus::installed()['version'],
        ];
    }

    /**
     * @return array<mixed>
     */
    public function login(): array
    {
        $d = Input::read([
            'username' => Input::USERNAME,
            'password' => 'required|string|max:1024',
            'remember' => 'required|boolean:strict',
        ]);
        $name = strtolower($d['username']);
        $key = 'login:'.request()->ip().':'.$name;
        abort_if(RateLimiter::tooManyAttempts($key, 5), 429);
        RateLimiter::hit($key);
        $user = (new Timebox)->call(function () use ($name, $d) {
            $user = User::where('username', $name)->first();
            $cost = sprintf('%02d', config('hashing.bcrypt.rounds', 12));
            $dummy = '$2y$'.$cost.'$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.';
            ApiError::ensure(Hash::check($d['password'], $user->password ?? $dummy) && $user !== null, 'invalid_credentials', 401);

            return $user;
        }, 200000);
        ApiError::ensure((bool) $user->is_active, 'account_disabled', 403);
        RateLimiter::clear($key);

        return $this->signIn($user, $d['remember']);
    }

    /**
     * @return array<mixed>
     */
    public function signIn(User $user, bool $remember = false): array
    {
        request()->session()->invalidate();
        Auth::login($user, $remember);
        request()->session()->regenerate();
        $user->last_login_at = now();
        $user->save();

        return $this->session();
    }

    public function logout(): Response
    {
        Auth::logout();
        request()->session()->invalidate();
        request()->session()->regenerateToken();

        return response()->noContent();
    }

    public function confirm(): Response
    {
        $d = Input::read(['password' => 'required|string|max:1024']);
        ApiError::ensure(Hash::check($d['password'], Auth::user()->password), 'invalid_credentials', 401);
        session(['confirmed' => ['user' => Auth::id(), 'time' => now()->timestamp]]);

        return response()->noContent();
    }

    /**
     * @return array<string, string>
     */
    public function pulse(): array
    {
        return Pulse::marks(Auth::user());
    }

    /**
     * The name for signing in. Sessions and matches hang on the account itself and go on.
     *
     * @return array<mixed>
     */
    public function username(): array
    {
        $d = Input::read(['username' => Input::USERNAME, 'password' => 'required|string|max:1024']);
        $name = strtolower($d['username']);
        $user = Auth::user();
        try {
            DB::transaction(function () use ($user, $d, $name) {
                $locked = User::lockForUpdate()->findOrFail($user->id);
                ApiError::ensure(Hash::check($d['password'], $locked->password), 'invalid_credentials', 401);
                ApiError::ensure(! User::where('username', $name)->where('id', '!=', $user->id)->exists(), 'username_taken', 409);
                $locked->username = $name;
                $locked->save();
            });
        } catch (UniqueConstraintViolationException) {
            throw new ApiError('username_taken', 409);
        }

        return $user->refresh()->me();
    }

    public function password(): Response
    {
        $d = Input::read(['currentPassword' => 'required|string|max:1024', 'password' => Input::PASSWORD]);
        $user = Auth::user();
        DB::transaction(function () use ($user, $d) {
            $locked = User::lockForUpdate()->findOrFail($user->id);
            ApiError::ensure(Hash::check($d['currentPassword'], $locked->password), 'invalid_credentials', 401);
            Accounts::revoke($locked, $d['password'], true);
        });
        $user->refresh();
        session()->forget('confirmed');
        request()->session()->regenerate(true);

        return response()->noContent();
    }

    /**
     * @return array<mixed>
     */
    public function update(): array
    {
        $d = Input::read([
            'name' => 'sometimes|'.Input::NAME,
            'settings' => 'sometimes|array:locale,theme,consentMode,statsVisibility,preferredDoubles,inputMode,confirmVisits,lastSetupMinutes,goals,programs',
            'settings.locale' => 'sometimes|string|in:de,en',
            'settings.theme' => 'sometimes|string|in:system,light,dark',
            'settings.consentMode' => 'sometimes|string|in:auto,confirm',
            'settings.statsVisibility' => 'sometimes|string|in:members,private',
            'settings.inputMode' => 'sometimes|string|in:quick,detailed',
            'settings.confirmVisits' => 'sometimes|string|in:off,remote,always',
            'settings.lastSetupMinutes' => 'sometimes|integer:strict|between:1,1440',
            'settings.preferredDoubles' => 'sometimes|array|list|max:21',
            'settings.preferredDoubles.*' => 'integer:strict|distinct|in:1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,25',
            'settings.goals' => 'sometimes|array|list|max:8',
            'settings.goals.*' => 'array:period,kind,target',
            'settings.goals.*.period' => 'required|string|in:week,month',
            'settings.goals.*.kind' => 'required|string|in:matches,sessions,minutes,count180',
            'settings.goals.*.target' => 'required|integer:strict|between:1,9999',
            'settings.programs' => 'sometimes|array|list|max:20',
            'settings.programs.*' => 'array:name,config',
            'settings.programs.*.name' => ['required', 'string', 'max:40', 'distinct:ignore_case', 'regex:/^\S(.*\S)?$/Du'],
            'settings.programs.*.config' => 'required|array:mode,format,start,in,out,variant,rounds,hit,targets,visits,program,attempts',
        ]);
        $goals = array_map(fn ($g) => $g['period'].$g['kind'], $d['settings']['goals'] ?? []);
        ApiError::ensure($goals === array_unique($goals));
        foreach ($d['settings']['programs'] ?? [] as ['config' => $config]) {
            if (($config['program'] ?? null) === 'random') {
                // Drawn anew for each training, so there is nothing to keep.
                ApiError::ensure(($config['targets'] ?? null) === []);
                $config['targets'] = [2];
            }
            MatchEngine::validateSetup($config, [['members' => ['me']]]);
        }
        $user = Auth::user();
        if (isset($d['name'])) {
            $p = $user->profile();
            DB::table('players')->where('id', $p->id)->update(['name' => $d['name']]);
            Accounts::changed($p->id);
        }

        // Read again under a lock: another device may have changed another setting since this request began.
        [$me, $confirms] = DB::transaction(function () use ($user, $d) {
            $user = User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $before = $user->settings['confirmVisits'] ?? User::DEFAULTS['confirmVisits'];
            $user->settings = ($d['settings'] ?? []) + $user->settings;
            $user->save();

            return [$user->me(), ($user->settings['confirmVisits'] ?? User::DEFAULTS['confirmVisits']) !== $before];
        }, 3);
        if ($confirms) {
            // Somebody else may enter for this player on their device.
            DB::table('matches')
                ->where('status', 'live')
                ->whereIn('id', DB::table('match_participants')->select('match_id')->where('player_id', $me['playerId']))
                ->increment('revision');
        }

        return $me;
    }
}

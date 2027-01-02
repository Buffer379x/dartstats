<?php

namespace App\Http\Controllers;

use App\Http\Access;
use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Services\Accounts;
use App\Services\Achievements;
use App\Services\Bots;
use App\Services\Ghosts;
use App\Services\PlayerData;
use App\Services\PlayerStats;
use App\Services\Rankings;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\HttpFoundation\Response;

final class PlayerController extends Controller
{
    /**
     * @return array<mixed>
     */
    private function player(\stdClass $p): array
    {
        return [
            'id' => $p->id,
            'name' => $p->name,
            'userId' => $p->user_id,
            'type' => $p->user_id ? 'user' : 'guest',
            'isMe' => $p->user_id === Auth::id(),
            'canManage' => ! $p->user_id && ($p->created_by === Auth::id() || Auth::user()->role === 'admin'),
            'archived' => $p->archived_at !== null,
        ];
    }

    /**
     * @return array<mixed>
     */
    public function index(): array
    {
        return DB::table('players')->whereNull('merged_into_id')->whereNotIn('id', Bots::ids())->orderBy('name')->get()->map($this->player(...))->all();
    }

    /**
     * @return array<mixed>
     */
    public function store(): array
    {
        $d = Input::read(['name' => Input::NAME, 'id' => Input::UUID]);
        ApiError::ensure(! Bots::is($d['id']), 'id_conflict', 409);
        $q = DB::table('players')->where('id', $d['id']);
        if (! $q->exists()) {
            try {
                DB::table('players')->insert($d + ['created_by' => Auth::id()]);
            } catch (UniqueConstraintViolationException) {
            }
        }
        $p = $q->firstOrFail();
        ApiError::ensure(! $p->user_id && $p->created_by === Auth::id(), 'id_conflict', 409);
        // A device may send a guest again that was merged in the meantime.
        while ($p->merged_into_id) {
            $p = DB::table('players')->where('id', $p->merged_into_id)->firstOrFail();
        }

        return $this->player($p);
    }

    /**
     * @return array<mixed>
     */
    public function update(string $id): array
    {
        abort_if(Bots::is($id), 404);

        return DB::transaction(function () use ($id) {
            $q = DB::table('players')->where('id', $id)->whereNull('merged_into_id');
            abort_unless($this->player($q->clone()->lockForUpdate()->firstOrFail())['canManage'], 403);
            $d = Input::read(['name' => 'sometimes|'.Input::NAME, 'archived' => 'sometimes|boolean:strict']);
            if (isset($d['archived'])) {
                $d['archived_at'] = $d['archived'] ? Input::now() : null;
                unset($d['archived']);
            }
            if ($d) {
                $q->update($d);
                Accounts::changed($id);
            }

            return $this->player($q->firstOrFail());
        });
    }

    /**
     * @return array<mixed>
     */
    public function rankings(): array
    {
        return Rankings::get(Auth::user());
    }

    /**
     * The own legs to play against. Nobody else gets to see them this way.
     *
     * @return array<mixed>
     */
    public function ghosts(): array
    {
        return Ghosts::of(Auth::user()->profile()->id);
    }

    /**
     * All of them under one set of rules, to choose from.
     *
     * @return array<mixed>
     */
    public function ghostLegs(): array
    {
        $d = Input::read(['rules' => 'required|string|json|max:2000', 'sort' => 'sometimes|string|in:recent,best', 'offset' => 'sometimes|integer|min:0|max:1000000']);
        $rules = json_decode($d['rules'], true);
        ApiError::ensure(is_array($rules) && in_array($rules['mode'] ?? null, Ghosts::MODES, true));
        Input::finite($rules);

        return Ghosts::pick(Auth::user()->profile()->id, $rules, ($d['sort'] ?? null) === 'best', (int) ($d['offset'] ?? 0));
    }

    /**
     * @return array<mixed>
     */
    public function stats(string $id, PlayerStats $stats): array
    {
        $p = $this->shown($id);
        $data = $stats->get($id);
        if ($p->user_id === Auth::id()) {
            return $data;
        }

        return [
            'opponents' => $this->withoutPrivate($data['opponents']),
            // Whoever may see the figures may not necessarily see the matches behind them.
            'records' => array_map(fn ($r) => $r ? ['matchId' => null] + $r : null, $data['records']),
        ] + $data;
    }

    /**
     * @return array<mixed>
     */
    public function achievements(string $id): array
    {
        $own = $this->shown($id)->user_id === Auth::id();

        return array_map(fn ($a) => $own ? $a : ['tiers' => array_map(
            fn ($tier) => ['goal' => $tier['goal'], 'reached' => $tier['reached'] ? ['matchId' => null] + $tier['reached'] : null],
            $a['tiers'],
        )] + $a, Achievements::get($id));
    }

    /** Somebody whose figures may be seen: guests, oneself and whoever does not keep them private. */
    private function shown(string $id): \stdClass
    {
        abort_if(Bots::is($id), 404);
        $p = DB::table('players')->where('id', $id)->whereNull('merged_into_id')->firstOrFail();
        if ($p->user_id && $p->user_id !== Auth::id()) {
            abort_if(User::findOrFail($p->user_id)->settings['statsVisibility'] === 'private', 404);
        }

        return $p;
    }

    /**
     * What an opponent with private statistics has won is not told to others.
     *
     * @param  list<array<string, mixed>>  $opponents
     * @return list<array<string, mixed>>
     */
    private function withoutPrivate(array $opponents): array
    {
        $owners = DB::table('players')
            ->whereIn('id', array_column($opponents, 'playerId'))
            ->whereNotNull('user_id')
            ->where('user_id', '!=', Auth::id())
            ->pluck('user_id', 'id');
        $private = User::whereIn('id', $owners)->get()->filter(fn (User $u) => $u->settings['statsVisibility'] === 'private')->pluck('id')->all();

        return array_map(
            fn ($o) => in_array($owners[$o['playerId']] ?? null, $private, true) ? ['lost' => null, 'legsLost' => null] + $o : $o,
            $opponents,
        );
    }

    /** Members may tidy up their own guests. Into an account only its owner (by a claim) or an administrator may merge. */
    public function merge(string $id): Response
    {
        [$id, $into] = [strtolower($id), strtolower(Input::read(['into' => Input::UUID])['into'])];
        ApiError::ensure($into !== $id);
        Access::confirmed();
        DB::transaction(function () use ($id, $into) {
            foreach (PlayerData::lock([$id, $into]) as $player => $p) {
                abort_unless($this->player($p)['canManage'] || ($player === $into && Auth::user()->role === 'admin'), 403);
            }
            PlayerData::merge($id, $into);
        }, 3);

        return response()->noContent();
    }

    public function reset(string $id): Response
    {
        $id = strtolower($id);
        if ($id === Auth::user()->profile()->id) {
            // Everything one has played is at stake. That it is really them is asked each time.
            $d = Input::read(['password' => 'required|string|max:1024']);
            ApiError::ensure(Hash::check($d['password'], Auth::user()->password), 'invalid_credentials', 401);
        } else {
            Access::confirmed();
        }
        DB::transaction(function () use ($id) {
            $p = PlayerData::lock([$id])[$id];
            abort_unless($p->user_id === Auth::id() || $this->player($p)['canManage'] || Auth::user()->role === 'admin', 403);
            PlayerData::reset($id);
        }, 3);

        return response()->noContent();
    }

    /**
     * @return array<mixed>
     */
    private function resource(\stdClass $c): array
    {
        return [
            'id' => $c->id,
            'guest' => ['id' => $c->guest_id, 'name' => $c->guest],
            'user' => ['id' => $c->user_id, 'name' => $c->claimant],
            'canDecide' => $c->created_by === Auth::id() || Auth::user()->role === 'admin',
            'createdAt' => Input::iso($c->created_at),
        ];
    }

    /**
     * @return array<mixed>
     */
    public function claims(): array
    {
        return PlayerData::claims(Auth::user())->get()->map($this->resource(...))->all();
    }

    /**
     * @return array<mixed>
     */
    public function claim(string $id): array
    {
        abort_if(Bots::is($id), 404);

        return DB::transaction(function () use ($id) {
            DB::table('players')->where('id', $id)->whereNull('user_id')->whereNull('merged_into_id')->lockForUpdate()->firstOrFail();
            $key = ['guest_id' => $id, 'user_id' => Auth::id(), 'status' => 'pending'];
            if (! DB::table('player_claims')->where($key)->exists()) {
                DB::table('player_claims')->insert($key + ['created_at' => Input::now()]);
            }

            return $this->resource(PlayerData::claims(Auth::user())->where('guest_id', $id)->where('c.user_id', Auth::id())->firstOrFail());
        });
    }

    public function approve(int $id): Response
    {
        return $this->decide($id, true);
    }

    public function reject(int $id): Response
    {
        return $this->decide($id, false);
    }

    private function decide(int $id, bool $approve): Response
    {
        DB::transaction(function () use ($id, $approve) {
            $c = PlayerData::claims(Auth::user())->where('c.id', $id)->firstOrFail();
            if ($approve) {
                PlayerData::lock([$c->guest_id, $c->target]);
            }
            $c = PlayerData::claims(Auth::user())->where('c.id', $id)->lockForUpdate()->firstOrFail();
            abort_unless($this->resource($c)['canDecide'] || (! $approve && $c->user_id === Auth::id()), 403);
            $audit = ['decided_at' => Input::now(), 'decided_by' => Auth::id()];
            if ($approve) {
                PlayerData::merge($c->guest_id, $c->target, true);
            }
            DB::table('player_claims')->where('id', $id)->update($audit + ['status' => $approve ? 'approved' : 'rejected']);
        }, 3);

        return response()->noContent();
    }
}

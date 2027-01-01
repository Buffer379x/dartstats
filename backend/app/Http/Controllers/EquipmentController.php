<?php

namespace App\Http\Controllers;

use App\Http\ApiError;
use App\Http\Input;
use App\Models\User;
use App\Services\Equipment;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/** Everybody sees and changes only their own. Every answer is the whole list, because one change can move the times of others. */
final class EquipmentController extends Controller
{
    private const MOST = 50;

    /**
     * @return list<array<string, mixed>>
     */
    public function index(): array
    {
        return Equipment::list(Auth::user());
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function save(string $id): array
    {
        $d = Input::read([
            'name' => Input::NAME,
            'barrel' => 'present|nullable|string|max:100',
            'shaft' => 'present|nullable|string|max:100',
            'flight' => 'present|nullable|string|max:100',
            // Grams with one decimal place.
            'weight' => 'present|nullable|numeric|min:1|max:60|decimal:0,1',
        ]);
        ApiError::ensure(! is_string($d['weight']));

        return $this->change(function (User $user) use ($id, $d) {
            $known = Equipment::owned($user)->where('id', $id)->first();
            ApiError::ensure($known !== null || ! DB::table('equipment')->where('id', $id)->exists(), 'id_conflict', 409);
            $data = array_intersect_key($d, array_flip(Equipment::PARTS));
            if ($known !== null) {
                DB::table('equipment')->where('id', $id)->update(['name' => $d['name'], 'data' => json_encode($data + json_decode($known->data, true))]);

                return;
            }
            ApiError::ensure(Equipment::owned($user)->count() < self::MOST, 'equipment_full', 409);
            DB::table('equipment')->insert([
                'id' => $id,
                'user_id' => $user->id,
                'player_id' => $user->profile()->id,
                'name' => $d['name'],
                'data' => json_encode($data + ['uses' => []]),
                'created_at' => Input::now(),
            ]);
        });
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function activate(): array
    {
        $d = Input::read(['id' => 'required|'.Input::UUID, 'from' => 'required|string', 'active' => 'required|boolean:strict']);

        return $this->change(fn (User $user) => Equipment::use($user, $d['id'], Input::date($d['from']), $d['active']));
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function destroy(string $id): array
    {
        return $this->change(fn (User $user) => abort_unless(
            Equipment::owned($user)->where('id', $id)->delete() === 1, 404));
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function change(\Closure $apply): array
    {
        $user = Auth::user();
        DB::transaction(function () use ($apply, $user) {
            // One change after the other: they move the times of each other. And none for an account that is being deleted.
            abort_if(DB::table('players')->where('user_id', $user->id)->lockForUpdate()->first() === null, 401);
            $apply($user);
        }, 3);

        return Equipment::list($user);
    }
}

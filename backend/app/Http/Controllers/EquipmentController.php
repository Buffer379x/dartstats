<?php

namespace App\Http\Controllers;

use App\Http\ApiError;
use App\Http\Input;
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
        return Equipment::list(Auth::user()->profile()->id);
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

        return $this->change(function (string $player) use ($id, $d) {
            $known = DB::table('equipment')->where('id', $id)->first();
            ApiError::ensure($known === null || $known->player_id === $player, 'id_conflict', 409);
            $data = array_intersect_key($d, array_flip(Equipment::PARTS));
            if ($known !== null) {
                DB::table('equipment')->where('id', $id)->update(['name' => $d['name'], 'data' => json_encode($data + json_decode($known->data, true))]);

                return;
            }
            ApiError::ensure(DB::table('equipment')->where('player_id', $player)->count() < self::MOST, 'equipment_full', 409);
            DB::table('equipment')->insert([
                'id' => $id,
                'player_id' => $player,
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
        $d = Input::read(['id' => 'present|nullable|string|uuid|lowercase', 'from' => 'required|string']);

        return $this->change(function (string $player) use ($d) {
            abort_unless($d['id'] === null || DB::table('equipment')->where('id', $d['id'])->where('player_id', $player)->exists(), 404);
            Equipment::use($player, $d['id'], Input::date($d['from']));
        });
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function destroy(string $id): array
    {
        return $this->change(fn (string $player) => abort_unless(
            DB::table('equipment')->where('id', $id)->where('player_id', $player)->delete() === 1, 404));
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function change(\Closure $apply): array
    {
        $player = Auth::user()->profile()->id;
        DB::transaction(function () use ($apply, $player) {
            // One change after the other: they move the times of each other.
            DB::table('players')->where('id', $player)->lockForUpdate()->first();
            $apply($player);
        }, 3);

        return Equipment::list($player);
    }
}

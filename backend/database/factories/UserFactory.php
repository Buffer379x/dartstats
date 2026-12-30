<?php

namespace Database\Factories;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/** @extends Factory<User> */
class UserFactory extends Factory
{
    public function definition(): array
    {
        return ['username' => fake()->unique()->userName(), 'password' => Hash::make('password123'), 'offline_salt' => Str::random(48), 'settings' => User::DEFAULTS, 'is_active' => true, 'role' => 'user'];
    }

    public function configure(): static
    {
        return $this->afterCreating(fn (User $user) => DB::table('players')->insert(['id' => Str::uuid()->toString(), 'user_id' => $user->id, 'created_by' => $user->id, 'name' => $user->username]));
    }
}

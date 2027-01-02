<?php

namespace App\Models;

use App\Services\TestData;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * @property array<string,mixed> $settings
 * @property Carbon|null $last_login_at
 */
#[Hidden(['password', 'remember_token', 'offline_salt'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory;

    const DEFAULTS = [
        'locale' => 'de',
        'theme' => 'system',
        'consentMode' => 'auto',
        'statsVisibility' => 'members',
        'preferredDoubles' => [],
        'inputMode' => 'detailed',
        'confirmVisits' => 'always',
        'lastSetupMinutes' => 60,
        'goals' => [],
        'programs' => [],
    ];

    /**
     * @return array<string,string>
     */
    protected function casts(): array
    {
        return ['settings' => 'array', 'is_active' => 'boolean', 'last_login_at' => 'datetime'];
    }

    public function profile(): \stdClass
    {
        return DB::table('players')->where('user_id', $this->id)->firstOrFail();
    }

    /**
     * @return array<mixed>
     */
    public function me(): array
    {
        $p = $this->profile();

        return [
            'id' => $this->id,
            'username' => $this->username,
            'name' => $p->name,
            'role' => $this->role,
            'playerId' => $p->id,
            // Accounts from before a setting existed do not have it.
            'settings' => $this->settings + self::DEFAULTS,
            'demo' => TestData::present(),
        ];
    }
}

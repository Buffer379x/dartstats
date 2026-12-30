<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

final class Settings
{
    const DEFAULTS = ['invitationsEnabled' => true, 'membersMayInvite' => false, 'backupKeepDays' => 30, 'automaticBackups' => true];

    /**
     * @return array<mixed>
     */
    public static function get(): array
    {
        return json_decode(DB::table('settings')->where('key', 'admin')->value('value') ?? '{}', true) + self::DEFAULTS;
    }

    /**
     * @param  array<mixed>  $data
     * @return array<mixed>
     */
    public static function save(array $data): array
    {
        DB::table('settings')->updateOrInsert(['key' => 'admin'], ['value' => json_encode($data)]);

        return $data;
    }
}

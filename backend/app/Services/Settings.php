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
     * Only what is named changes, so that two admins do not take back what the other one has chosen.
     *
     * @param  array<mixed>  $changes
     * @return array<mixed>
     */
    public static function save(array $changes): array
    {
        return DB::transaction(static function () use ($changes): array {
            DB::table('settings')->insertOrIgnore(['key' => 'admin', 'value' => '{}']);
            DB::table('settings')->where('key', 'admin')->lockForUpdate()->value('value');
            $data = $changes + self::get();
            DB::table('settings')->where('key', 'admin')->update(['value' => json_encode($data)]);

            return $data;
        });
    }
}

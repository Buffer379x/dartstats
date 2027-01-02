<?php

use App\Http\Input;
use App\Models\User;
use App\Services\Accounts;
use App\Services\Backups;
use App\Services\Projection;
use App\Services\Restore;
use App\Services\Settings;
use App\Services\Tables;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;
use Illuminate\Support\Facades\Validator;

// Creates the tables of a new installation. Repeatable after an interruption, refuses foreign tables.
Artisan::command('dartstats:tables', function () {
    try {
        Tables::prepare();
    } catch (RuntimeException $e) {
        $this->error($e->getMessage());

        return 1;
    }

    $code = $this->call('migrate', ['--force' => true]);
    if ($code === 0) {
        Tables::release();
    }

    return $code;
});
// Without --password the environment variable DARTSTATS_ADMIN_PASSWORD is used, then a prompt.
// --needed only tells whether an administrator is missing.
Artisan::command('dartstats:install {--username=} {--name=} {--password=} {--locale=de} {--needed}', function () {
    if ($this->option('needed')) {
        $this->line(User::where('role', 'admin')->exists() ? 'no' : 'yes');

        return 0;
    }
    if ($this->call('dartstats:tables') !== 0) {
        return 1;
    }
    if (User::where('role', 'admin')->exists()) {
        $this->error('An administrator already exists.');

        return 1;
    }
    $data = [
        'username' => $this->option('username') ?? $this->ask('Username'),
        'name' => $this->option('name') ?? $this->ask('Name'),
        'password' => $this->option('password') ?? (getenv('DARTSTATS_ADMIN_PASSWORD') ?: $this->secret('Password')),
        'locale' => $this->option('locale'),
    ];
    if (Validator::make($data, [
        'username' => Input::USERNAME,
        'name' => Input::NAME,
        'password' => Input::PASSWORD,
        'locale' => 'required|in:de,en',
    ])->fails()) {
        $this->error('Invalid account details.');

        return 1;
    }
    Accounts::create($data, 'admin');
    $this->info('Administrator created.');

    return 0;
});
Artisan::command('dartstats:backup {--reason=manual} {--app-version=}', function (Backups $backups) {
    try {
        $this->line($backups->create($this->option('reason'), $this->option('app-version'))['name']);

        return 0;
    } catch (Throwable $e) {
        $this->error($e->getMessage());

        return 1;
    }
});
Artisan::command('dartstats:backup-list', function (Backups $backups) {
    $this->table(['File', 'Bytes', 'Version', 'Created', 'Reason'], array_map('array_values', $backups->all()));
});
Artisan::command('dartstats:restore {file} {--force}', function (Restore $restore) {
    if (! $this->option('force') && ! $this->confirm('Replace the database and uploads?')) {
        return 1;
    }
    try {
        $result = $restore->run($this->argument('file'));
        if ($result === 'restored') {
            $this->info('Restored. The local .env was left unchanged.');

            return 0;
        }
        $this->error(match ($result) {
            'returned' => 'This backup could not be loaded. The data from before is back.',
            'failed' => 'The data from before could not be saved. Nothing was changed.',
            default => 'The data is incomplete and the app stays closed. Every visit tries again. Reason: '.$restore->problem,
        });
    } catch (Throwable $e) {
        $this->error($e->getMessage());
    }

    return 1;
});
Artisan::command('dartstats:rebuild-stats {--match=}', function () {
    $id = $this->option('match');
    foreach (DB::table('matches')->when($id, fn ($q) => $q->where('id', $id))->select('id')->lazyById(100) as $m) {
        Projection::rebuild($m->id);
    }
});
Artisan::command('dartstats:prune', function (Backups $backups) {
    $backups->prune();
    // Left behind by a version that does not know of them.
    DB::table('match_messages')->whereNotIn('match_id', DB::table('matches')->select('id'))->delete();
});
Schedule::command('dartstats:backup --reason=scheduled')->dailyAt('02:00')->when(fn () => Settings::get()['automaticBackups']);
Schedule::command('dartstats:prune')->dailyAt('03:00');

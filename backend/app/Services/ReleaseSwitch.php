<?php

namespace App\Services;

use Illuminate\Contracts\Console\Kernel as Console;
use Illuminate\Contracts\Http\Kernel as Web;
use Illuminate\Http\Request;
use RuntimeException;
use Throwable;

/**
 * Changes the active version on a webspace whose "current" is a real folder. Works in two requests:
 * the old version puts the new one in its place, the first request after that is answered by the new
 * version, which adapts the database or changes back. An interruption at any point is repaired by
 * the next request.
 *
 * public/index.php loads this file before anything else, and after a switch the class loader would
 * read files of the other version. So nothing here may need another class, except inside migrate().
 */
final class ReleaseSwitch
{
    private const ATTEMPTS = 2;

    public readonly string $current;

    private string $private;

    /** @var resource|null */
    private $handle = null;

    /** @var resource|null Shared by all requests, so that a switch can wait for them. */
    private static $request = null;

    private bool $finished = false;

    public function __construct(public readonly string $base)
    {
        $this->current = $base.'/current';
        $this->private = $base.'/shared/storage/app/private';
    }

    /** Null unless this is an installation this class can update. */
    public static function of(string $release): ?self
    {
        $base = dirname($release);

        return basename($release) === 'current' && ! is_link($release)
            && is_file($base.'/shared/.env')
            && preg_match('/^SWITCH_MODE=rename$/m', (string) @file_get_contents($base.'/deploy.conf'))
            && is_writable($base) && is_writable($release) && self::isVersion((string) self::versionIn($release))
            // Without this check PHP would run the old version until it is restarted.
            && (! filter_var(ini_get('opcache.enable'), FILTER_VALIDATE_BOOL) || filter_var(ini_get('opcache.validate_timestamps'), FILTER_VALIDATE_BOOL))
            ? new self($base) : null;
    }

    /** For the locks only, in both layouts: "current" is a folder, or a link to releases/VERSION. */
    public static function at(string $release): ?self
    {
        $above = dirname($release);
        $base = basename($above) === 'releases' ? dirname($above) : $above;

        return is_file($base.'/shared/.env') && is_dir($base.'/shared/storage/app/private') ? new self($base) : null;
    }

    /** Called for every request, so the usual case costs one lock and two file checks. */
    public static function resume(string $release): void
    {
        $base = dirname($release);
        $private = $base.'/shared/storage/app/private';
        $here = is_file($base.'/shared/.env') && is_dir($private);
        // Held until the end of the request. First the lock, then the check: drain() relies on that.
        // Where "current" is a link, the folder above is not the installation, but storage leads to the same file.
        self::$request = @fopen(($here ? $private : $release.'/storage/app/private').'/requests.lock', 'c') ?: null;
        if (self::$request) {
            flock(self::$request, LOCK_SH | LOCK_NB);
        }
        if (! $here) {
            return;
        }
        // Restoring a backup comes first. It goes on with whatever version is there.
        if (is_file($private.'/restore.json')) {
            if (is_file($release.'/public/install.php')) {
                // The installation ZIP was unpacked meanwhile, to the last file. What it has closed would stay closed.
                @unlink($base.'/shared/storage/framework/maintenance.php');
            }

            return;
        }
        if (! is_file($private.'/update.json') && ! (is_file($release.'/public/install.php') && is_writable($release.'/public'))) {
            return;
        }
        self::release();
        $switch = new self($base);
        if ($switch->lock()) {
            // Somebody else may have finished it in the meantime.
            clearstatcache();
            $state = $switch->state();
            if (is_file($release.'/public/install.php') || ($state && $state['unpacked'])) {
                $switch->finishUnpacked($state);
            } elseif ($state) {
                $switch->finish($state);
            }
            $switch->unlock();
        }
        self::answer();
    }

    private static function release(): void
    {
        if (self::$request) {
            fclose(self::$request);
            self::$request = null;
        }
    }

    private static function answer(): never
    {
        http_response_code(503);
        header('Retry-After: 2');
        header('Cache-Control: no-store');
        if (str_starts_with($_SERVER['REQUEST_URI'] ?? '', '/api/')) {
            header('Content-Type: application/json');
            echo '{"code":"maintenance","message":"maintenance"}';
        } else {
            header('Content-Type: text/html; charset=utf-8');
            header('Refresh: 3');
            echo '<!doctype html><title>DartStats</title><p>DartStats …</p>';
        }
        exit;
    }

    // ---- Locks and state ----------------------------------------------------------------------

    /** Ends with the process, so nothing can be left behind. */
    public function lock(): bool
    {
        $handle = @fopen($this->private.'/update.lock', 'c');
        if (! $handle || ! flock($handle, LOCK_EX | LOCK_NB)) {
            return false;
        }
        $this->handle = $handle;

        return true;
    }

    /** Keeps dartstats-deploy out until the update is finished, across both requests. */
    public function unlock(): void
    {
        if ($this->handle && $this->state() === null && is_link($this->base.'/.deploy-lock')) {
            @unlink($this->base.'/.deploy-lock');
        }
        if ($this->handle) {
            fclose($this->handle);
            $this->handle = null;
        }
    }

    /**
     * dartstats-deploy creates a folder with this name. A link keeps it out as well and tells whose
     * lock it is: with update.lock held, a link can only be left over from a killed request.
     */
    public function claim(): bool
    {
        $lock = $this->base.'/.deploy-lock';
        if (is_link($lock)) {
            return true;
        }
        // Left behind by a killed dartstats-deploy, which never takes that long.
        if (is_dir($lock) && filemtime($lock) < time() - 3600) {
            @rmdir($lock);
        }

        return @symlink('web', $lock);
    }

    public function pending(): bool
    {
        return $this->state() !== null;
    }

    /** From here on every new request is answered with "maintenance", and the running ones have ended. */
    public function begin(string $from, string $to): void
    {
        $this->note(['from' => $from, 'to' => $to]);
        self::drain($this->private);
    }

    /** Waits for all requests that began before. Whoever calls it has already closed the door for new ones. */
    public static function drain(?string $private = null): void
    {
        self::release();
        $handle = fopen(($private ?? dirname(__DIR__, 2).'/storage/app/private').'/requests.lock', 'c');
        for ($i = 0; $handle && ! flock($handle, LOCK_EX | LOCK_NB); $i++) {
            self::check($i < 300, 'other requests do not end');
            usleep(100_000);
        }
        if ($handle) {
            fclose($handle);
        }
    }

    /**
     * unpacked: the installation ZIP was unpacked over the installation, there is no "from" then.
     * migrating: the database may already have changed.
     *
     * @return array{from: string, to: string, attempts: int, blocked: bool, backup: bool, unpacked: bool, migrating: bool}|null
     */
    private function state(): ?array
    {
        $s = json_decode((string) @file_get_contents($this->private.'/update.json'), true);

        return is_array($s) ? [
            'from' => (string) ($s['from'] ?? ''), 'to' => (string) ($s['to'] ?? ''),
            'attempts' => (int) ($s['attempts'] ?? 0), 'blocked' => (bool) ($s['blocked'] ?? false),
            'backup' => (bool) ($s['backup'] ?? false), 'unpacked' => (bool) ($s['unpacked'] ?? false),
            'migrating' => (bool) ($s['migrating'] ?? false),
        ] : null;
    }

    /**
     * @param  array<string, mixed>|null  $state
     */
    public function note(?array $state): void
    {
        $file = $this->private.'/update.json';
        if ($state === null) {
            @unlink($file);

            return;
        }
        $json = json_encode($state, JSON_THROW_ON_ERROR);
        self::check(@file_put_contents($file.'.new', $json) === strlen($json) && @rename($file.'.new', $file), 'state');
    }

    /** Within that time PHP may still run cached code of the version that was here before. */
    private static function fresh(int $changed): bool
    {
        return $changed > time() - 1 - max(2, (int) ini_get('opcache.revalidate_freq'));
    }

    // ---- The new version finishes the update ----------------------------------------------------

    /**
     * @param  array{from: string, to: string, attempts: int, blocked: bool, backup: bool, unpacked: bool, migrating: bool}  $state
     */
    private function finish(array $state): void
    {
        if ($state['blocked']) {
            return;
        }
        if (self::versionIn($this->current) !== $state['to']) {
            // Interrupted before the switch: the old version is still in place.
            $this->abandon($state, 'abgebrochen');

            return;
        }
        if ($state['attempts'] === 0 && self::fresh((int) filemtime($this->private.'/update.json'))) {
            return;
        }
        if ($state['attempts'] >= self::ATTEMPTS) {
            $this->goBack($state, 'Start der neuen Version');

            return;
        }
        $this->note(['attempts' => $state['attempts'] + 1] + $state);
        // Fatal errors do not end up in the catch below.
        register_shutdown_function(function () use ($state): void {
            if (! $this->finished) {
                $this->goBack($state, 'Start der neuen Version');
                $this->unlock();
                self::answer();
            }
        });
        try {
            $this->migrate();
            $this->finished = true;
        } catch (Throwable $e) {
            $this->finished = true;
            self::log($e);
            $this->goBack($state, 'Start der neuen Version');

            return;
        }
        $this->record($state['to'], $state['from'], 'success');
        $this->note(null);
        $this->tidy();
    }

    /**
     * The installation ZIP was unpacked over an existing installation. There is no way back then.
     * Its first file is maintenance.php, its last one install.php. Both are removed at the start, so
     * they tell whether the ZIP is just being unpacked once more after a failed attempt.
     *
     * @param  array{from: string, to: string, attempts: int, blocked: bool, backup: bool, unpacked: bool, migrating: bool}|null  $state
     */
    private function finishUnpacked(?array $state): void
    {
        $installer = $this->current.'/public/install.php';
        $version = (string) self::versionIn($this->current);
        if (! $this->claim() || ! self::isVersion($version)) {
            return;
        }
        $again = $state !== null && $state['unpacked'];
        if (is_file($installer)) {
            if (self::fresh((int) filectime($installer))) {
                return;
            }
            // The backup shows the state before the first attempt, so later ones do not repeat it.
            $state = ['from' => (string) $this->previous(), 'to' => $version, 'attempts' => 0, 'unpacked' => true, 'backup' => $again && $state['backup']];
            $this->note($state);
            if (! $this->up() || ! @unlink($installer)) {
                return;
            }
            if (function_exists('opcache_reset')) {
                @opcache_reset();
            }
        } elseif (! $again || is_file($this->base.'/shared/storage/framework/maintenance.php')
            || ($state['attempts'] > 0 && filemtime($this->private.'/update.json') > time() - 30)) {
            return;
        }
        $this->note(['attempts' => $state['attempts'] + 1] + $state);
        try {
            $this->migrate();
        } catch (Throwable $e) {
            self::log($e);

            return;
        }
        $this->record($version, $state['from'] ?: null, 'success');
        $this->note(null);
        // Kept from before somebody went back to an older version. The next switch needs this name.
        self::remove($this->base.'/releases/'.$version);
    }

    private function migrate(): void
    {
        @set_time_limit(300);
        ignore_user_abort(true);
        ini_set('display_errors', '0');
        require_once $this->current.'/vendor/autoload.php';
        $app = require $this->current.'/bootstrap/app.php';
        $console = $app->make(Console::class);
        $console->bootstrap();
        $state = $this->state() ?? [];
        if (($state['unpacked'] ?? false) && ! $state['backup']) {
            // The data still belongs to the previous version, only that one can restore it unchanged.
            $of = $state['from'] === '' ? [] : ['--app-version' => $state['from']];
            self::check($console->call('dartstats:backup', ['--reason' => 'pre-update'] + $of) === 0, 'backup: '.$console->output());
            $state['backup'] = true;
        }
        $this->note(['migrating' => true] + $state);
        self::check($console->call('migrate', ['--force' => true]) === 0, 'migrate: '.$console->output());
        self::check($this->up(), 'maintenance');
        $health = $app->make(Web::class)->handle(Request::create('/api/v1/health'));
        self::check($health->getStatusCode() === 200, 'health: '.$health->getContent());
    }

    /**
     * @param  array{from: string, to: string, attempts: int, blocked: bool, backup: bool, unpacked: bool, migrating: bool}  $state
     */
    private function goBack(array $state, string $reason): void
    {
        $floor = trim((string) @file_get_contents($this->current.'/database/rollback-floor'));
        // MySQL keeps the finished parts of a migration that failed, so its start is what counts.
        $migrating = $this->state()['migrating'] ?? true;
        if (! self::isVersion($state['from']) || ! is_dir($this->base.'/releases/'.$state['from']) || ($migrating && $floor !== '' && version_compare($state['from'], $floor, '<'))) {
            $this->record($state['to'], $state['from'], 'failed', "Abbruch bei: $reason. Kein Zurück möglich, siehe UPDATE-GUIDE.md");
            $this->note(['blocked' => true] + $state);

            return;
        }
        try {
            $this->swap($state['to'], $state['from']);
        } catch (Throwable $e) {
            self::log($e);

            return;
        }
        $this->abandon($state, $reason);
    }

    /**
     * The version $state['from'] is active and stays.
     *
     * @param  array{from: string, to: string, ...}  $state
     */
    public function abandon(array $state, string $reason): void
    {
        if (self::versionIn($this->current) === null) {
            return; // Nothing usable is active: keep everything that could help.
        }
        if (! $this->up()) {
            return; // The next request tries again.
        }
        $this->record($state['to'], $state['from'], 'failed', "Abbruch bei: $reason");
        $this->note(null);
        // A new version that did not start is of no use. An older one on the way back has already run here.
        if (self::isVersion($state['to']) && version_compare($state['to'], (string) self::versionIn($this->current), '>')) {
            self::remove($this->base.'/releases/'.$state['to']);
        }
    }

    // ---- Files ----------------------------------------------------------------------------------

    /** Relative links: SSH and the web server see the webspace under different paths. */
    private static function link(string $release, string $shared): void
    {
        foreach (['.env', 'storage'] as $name) {
            if (is_link("$release/$name")) {
                unlink("$release/$name");
            }
            self::check(symlink("$shared/$name", "$release/$name"), 'link');
        }
    }

    public function swap(string $old, string $new): void
    {
        $releases = $this->base.'/releases';
        self::check(self::isVersion($old) && self::isVersion($new) && is_dir("$releases/$new") && ! file_exists("$releases/$old"), 'folders');
        self::link("$releases/$new", '../shared');
        // dartstats-deploy repairs an interrupted switch with this file.
        file_put_contents($this->base.'/.switching', "$old $new\n");
        self::check(@rename($this->current, "$releases/$old"), 'rename');
        if (! @rename("$releases/$new", $this->current)) {
            if (@rename("$releases/$old", $this->current)) {
                @unlink($this->base.'/.switching');
            }
            throw new RuntimeException('rename');
        }
        try {
            self::link("$releases/$old", '../../shared');
        } catch (Throwable $e) {
            self::log($e); // The switch itself is done.
        }
        @unlink($this->base.'/.switching');
        @touch($this->private.'/update.json');
        clearstatcache(true);
        if (function_exists('opcache_reset')) {
            @opcache_reset();
        }
    }

    private function up(): bool
    {
        $files = [$this->base.'/shared/storage/framework/down', $this->base.'/shared/storage/framework/maintenance.php'];
        array_map(fn ($file) => @unlink($file), $files);
        clearstatcache();

        return array_filter($files, 'is_file') === [];
    }

    /** Removes a folder without ever following a link: every version links to the shared data. */
    public static function remove(string $path): void
    {
        if (is_link($path) || is_file($path)) {
            @unlink($path);
        } elseif (is_dir($path)) {
            foreach (array_diff(scandir($path) ?: [], ['.', '..']) as $name) {
                self::remove("$path/$name");
            }
            @rmdir($path);
        }
    }

    private function tidy(): void
    {
        $script = $this->base.'/bin/dartstats-deploy';
        if (@copy($this->current.'/deploy/dartstats-deploy', "$script.new")) {
            chmod("$script.new", 0700);
            rename("$script.new", $script);
        }
        preg_match('/^KEEP_RELEASES=(\d+)$/m', (string) @file_get_contents($this->base.'/deploy.conf'), $m);
        $folders = glob($this->base.'/releases/[0-9]*', GLOB_ONLYDIR) ?: [];
        usort($folders, fn ($a, $b) => version_compare(basename($b), basename($a)));
        foreach (array_slice($folders, max(1, (int) ($m[1] ?? 3) - 1)) as $folder) {
            self::remove($folder);
        }
    }

    public static function versionIn(string $release): ?string
    {
        $version = json_decode((string) @file_get_contents($release.'/release.json'), true)['version'] ?? null;

        return is_string($version) ? $version : null;
    }

    private static function isVersion(string $version): bool
    {
        return preg_match('/^\d+\.\d+\.\d+[0-9A-Za-z.+-]*$/D', $version) === 1;
    }

    /** The version that ran here last, for the case that its files are already replaced. */
    private function previous(): ?string
    {
        foreach (array_reverse(@file($this->private.'/deployments.jsonl') ?: []) as $line) {
            $entry = json_decode($line, true);
            if (($entry['status'] ?? null) === 'success' && self::isVersion((string) ($entry['version'] ?? ''))) {
                return $entry['version'];
            }
        }

        return null;
    }

    private function record(string $version, ?string $previous, string $status, ?string $message = null): void
    {
        @file_put_contents($this->private.'/deployments.jsonl', json_encode([
            'version' => $version, 'previous' => $previous ?: null,
            'action' => $previous && version_compare($version, $previous, '<') ? 'rollback' : 'deploy',
            'status' => $status, 'message' => $message, 'at' => gmdate('Y-m-d\TH:i:s\Z'),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n", FILE_APPEND | LOCK_EX);
    }

    private static function log(Throwable $e): void
    {
        // The message of a query exception contains values, the one behind it does not.
        error_log('DartStats update: '.($e->getPrevious() ?? $e)->getMessage());
    }

    private static function check(bool $valid, string $what): void
    {
        if (! $valid) {
            throw new RuntimeException("Update failed: $what");
        }
    }
}

<?php

namespace App\Services;

use App\Http\ApiError;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Throwable;
use ZipArchive;

/**
 * Update from within the app. It can do exactly two things: replace the program with a newer release
 * that carries the signature of the release workflow, and change back to the version that ran before
 * and is still on the webspace. Neither an address nor a file comes from the request, no shell command
 * is run, and the webspace holds no key that could publish anything.
 */
final class Updater
{
    /** No prereleases: PHP and SemVer disagree on their order. */
    public const VERSION = '/^\d+\.\d+\.\d+$/D';

    private const ROOT = 'dartstats/current/';

    private const MAX_FILES = 30000;

    private const MAX_BYTES = 300_000_000;

    private const MAX_DOWNLOAD = 100_000_000;

    public function install(string $version): void
    {
        $switch = ReleaseSwitch::of(base_path());
        ApiError::ensure($switch !== null, 'update_unsupported', 409);
        ApiError::ensure($switch->lock() && ! $switch->pending() && ! Restore::pending(), 'update_running', 409);
        // Read under the lock: another update may have ended just now.
        $installed = (string) ReleaseSwitch::versionIn($switch->current);
        ApiError::ensure(version_compare($version, $installed, '>'), 'update_not_newer', 409);
        // From here on dartstats-deploy cannot touch releases/ either.
        ApiError::ensure($switch->claim(), 'update_running', 409);

        ignore_user_abort(true);
        @set_time_limit(300);
        $work = $switch->base.'/releases/.new-web';
        $target = $switch->base.'/releases/'.$version;
        try {
            ReleaseSwitch::remove($work);
            ApiError::ensure(@mkdir($work, 0755, true), 'update_failed', 422);
            $this->download($version, $work);
            self::unpack("$work/package.zip", $work, $version);
            ReleaseSwitch::remove($target);
            ApiError::ensure(@rename($work.'/'.rtrim(self::ROOT, '/'), $target), 'update_failed', 422);
        } catch (Throwable $e) {
            ReleaseSwitch::remove($work);
            $switch->unlock();
            throw $e;
        }
        ReleaseSwitch::remove($work);
        // After the response, because from the switch on this process must not load any more classes.
        app()->terminating(fn () => $this->activate($switch, $installed, $version));
    }

    /** Back to the version this one has replaced. Its first request finishes the switch, as after an update. */
    public function goBack(string $version): void
    {
        $switch = ReleaseSwitch::of(base_path());
        ApiError::ensure($switch !== null, 'update_unsupported', 409);
        ApiError::ensure($switch->lock() && ! $switch->pending() && ! Restore::pending(), 'update_running', 409);
        $installed = (string) ReleaseSwitch::versionIn($switch->current);
        ApiError::ensure($version === self::previous($switch), 'rollback_unavailable', 409);
        ApiError::ensure($switch->claim(), 'update_running', 409);

        ignore_user_abort(true);
        @set_time_limit(300);
        app()->terminating(fn () => $this->activate($switch, $installed, $version));
    }

    /** The newest version below the installed one, if it still runs with this database and can finish the switch. */
    public static function previous(?ReleaseSwitch $switch): ?string
    {
        if ($switch === null) {
            return null;
        }
        $installed = (string) ReleaseSwitch::versionIn($switch->current);
        $versions = array_filter(
            array_map(basename(...), glob($switch->base.'/releases/[0-9]*', GLOB_ONLYDIR) ?: []),
            fn ($v) => preg_match(self::VERSION, $v) && version_compare($v, $installed, '<'),
        );
        usort($versions, version_compare(...));
        $version = array_pop($versions);
        if ($version === null) {
            return null;
        }
        $floor = trim((string) @file_get_contents($switch->current.'/database/rollback-floor'));
        $release = $switch->base.'/releases/'.$version;

        return ($floor === '' || version_compare($version, $floor, '>='))
            && ReleaseSwitch::versionIn($release) === $version && self::complete($release) ? $version : null;
    }

    private function activate(ReleaseSwitch $switch, string $from, string $to): void
    {
        $step = 'Vorbereitung';
        try {
            $switch->begin($from, $to);
            Artisan::call('down', ['--retry' => 30]);
            $step = 'Datensicherung';
            app(Backups::class)->create('pre-update');
            $step = 'Aktivierung';
            $switch->swap($from, $to);
        } catch (Throwable $e) {
            report($e);
            $switch->abandon(['from' => $from, 'to' => $to], $step);
        }
        $switch->unlock();
    }

    private function download(string $version, string $dir): void
    {
        $name = "dartstats-install-$version.zip";
        $base = config('dartstats.downloads') ?: 'https://github.com/'.config('dartstats.repository').'/releases/download';
        $get = fn (string $file, int $timeout, int $limit, ?string $to = null) => Http::connectTimeout(5)
            ->timeout($timeout)
            ->withOptions([
                'allow_redirects' => ['max' => 3, 'protocols' => ['https']],
                // Anything but 0 ends the transfer.
                'progress' => fn ($total, $done) => max($total, $done) > $limit ? 1 : 0,
            ] + ($to ? ['sink' => $to] : []))
            ->get("$base/v$version/$file")
            ->throw();
        try {
            $hash = self::verified($get("$name.sha256", 15, 10_000)->body(), $get("$name.sha256.sig", 15, 10_000)->body(), $name);
            $get($name, 180, self::MAX_DOWNLOAD, "$dir/package.zip");
        } catch (ApiError $e) {
            throw $e;
        } catch (Throwable $e) {
            report($e);
            throw new ApiError('update_download_failed', 422);
        }
        ApiError::ensure(hash_equals($hash, (string) hash_file('sha256', "$dir/package.zip")), 'update_invalid');
    }

    /** The signed file names the package, so an old package cannot be passed off as a new version. */
    public static function verified(string $sum, string $signature, string $name): string
    {
        $key = openssl_pkey_get_public((string) file_get_contents(resource_path('update-key.pem')));
        ApiError::ensure($key !== false && openssl_verify($sum, $signature, $key, OPENSSL_ALGO_SHA256) === 1, 'update_invalid');
        ApiError::ensure(preg_match('/^([0-9a-f]{64})  (\S+)\n$/D', $sum, $m) === 1 && $m[2] === $name, 'update_invalid');

        return $m[1];
    }

    public static function unpack(string $file, string $dir, string $version): void
    {
        $zip = new ZipArchive;
        ApiError::ensure($zip->open($file, ZipArchive::RDONLY) === true && $zip->numFiles <= self::MAX_FILES, 'update_invalid');
        $names = [];
        $bytes = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $entry = $zip->statIndex($i);
            $name = $entry['name'] ?? '';
            ApiError::ensure(! preg_match('#(^|/)\.\.?(/|$)|^/|\\\\|\0#', $name), 'update_invalid');
            $bytes += $entry['size'] ?? 0;
            // The installer has no business in an update.
            if (str_starts_with($name, self::ROOT) && $name !== self::ROOT.'public/install.php') {
                $names[] = $name;
            }
        }
        ApiError::ensure($bytes <= self::MAX_BYTES, 'update_invalid');
        // The web server may be another user. Secrets are only in shared/.
        $umask = umask(022);
        try {
            ApiError::ensure($names !== [] && $zip->extractTo($dir, $names), 'update_failed');
        } finally {
            umask($umask);
            $zip->close();
        }
        $release = $dir.'/'.rtrim(self::ROOT, '/');
        ApiError::ensure(ReleaseSwitch::versionIn($release) === $version && self::complete($release), 'update_invalid');
    }

    /** The way back works only if these files do, and the health check does not see the frontend. */
    private static function complete(string $release): bool
    {
        try {
            foreach ([
                'public/index.php' => 'ReleaseSwitch::resume(', 'app/Services/ReleaseSwitch.php' => 'function resume(',
                'bootstrap/app.php' => 'Application::configure(', 'vendor/autoload.php' => 'getLoader(',
            ] as $file => $part) {
                $code = (string) file_get_contents("$release/$file");
                \PhpToken::tokenize($code, TOKEN_PARSE);
                // An empty file is valid PHP too.
                if (! str_contains($code, $part)) {
                    return false;
                }
            }
        } catch (Throwable) {
            return false;
        }
        // Without it the web server would answer on its own, and nobody could finish the switch.
        if (! is_file("$release/public/.htaccess")) {
            return false;
        }
        preg_match_all('#"(/assets/[^"]+)"#', (string) @file_get_contents($release.'/resources/spa/index.html'), $m);

        return $m[1] !== [] && array_filter($m[1], fn ($file) => ! is_file("$release/public$file")) === [];
    }
}

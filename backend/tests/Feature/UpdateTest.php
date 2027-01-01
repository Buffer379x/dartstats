<?php

namespace Tests\Feature;

use App\Http\ApiError;
use App\Models\User;
use App\Services\ReleaseSwitch;
use App\Services\Updater;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;
use ZipArchive;

/** The whole way with real packages is in scripts/test-installer.py. */
class UpdateTest extends TestCase
{
    use RefreshDatabase;

    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = sys_get_temp_dir().'/dartstats-update-'.bin2hex(random_bytes(4));
        mkdir($this->dir);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    public function test_only_a_confirmed_administrator_can_install(): void
    {
        Http::preventStrayRequests();
        $url = '/api/v1/admin/updates/install';
        $this->postJson($url, ['version' => '9.9.9'])->assertUnauthorized();
        $this->flushSession()->actingAs(User::factory()->create())->postJson($url, ['version' => '9.9.9'])->assertForbidden();
        $admin = User::factory()->create(['role' => 'admin']);
        $this->flushSession()->actingAs($admin)->postJson($url, ['version' => '9.9.9'])->assertForbidden()->assertJsonPath('code', 'password_confirmation_required');
        $this->withSession(['confirmed' => ['user' => $admin->id, 'time' => now()->timestamp]]);
        $this->postJson($url, ['version' => '../9.9.9'])->assertUnprocessable();
        // A development checkout has no folder layout that could be switched.
        $this->postJson($url, ['version' => '9.9.9'])->assertConflict()->assertJsonPath('code', 'update_unsupported');
        $this->getJson('/api/v1/admin/updates')->assertJsonPath('canInstall', false);
    }

    public function test_only_the_version_before_can_be_returned_to(): void
    {
        $url = '/api/v1/admin/updates/rollback';
        $this->postJson($url, ['version' => '0.0.1'])->assertUnauthorized();
        $this->flushSession()->actingAs(User::factory()->create())->postJson($url, ['version' => '0.0.1'])->assertForbidden();
        $admin = User::factory()->create(['role' => 'admin']);
        $this->flushSession()->actingAs($admin)->postJson($url, ['version' => '0.0.1'])->assertForbidden()->assertJsonPath('code', 'password_confirmation_required');
        $this->withSession(['confirmed' => ['user' => $admin->id, 'time' => now()->timestamp]]);
        $this->postJson($url, ['version' => '../0.0.1'])->assertUnprocessable();
        $this->postJson($url, ['version' => '0.0.1'])->assertConflict()->assertJsonPath('code', 'update_unsupported');
        $this->getJson('/api/v1/admin/updates')->assertJsonPath('previous', null);

        $release = function (string $folder, string $version) {
            foreach ([
                'public/index.php' => '<?php ReleaseSwitch::resume(1);', 'app/Services/ReleaseSwitch.php' => '<?php function resume() {}',
                'bootstrap/app.php' => '<?php Application::configure();', 'vendor/autoload.php' => '<?php getLoader();',
                'resources/spa/index.html' => '<script src="/assets/a.js">', 'public/assets/a.js' => '', 'public/.htaccess' => '',
                'release.json' => json_encode(['version' => $version]), 'database/rollback-floor' => "1.1.0\n",
            ] as $file => $content) {
                File::ensureDirectoryExists(dirname("$this->dir/$folder/$file"));
                file_put_contents("$this->dir/$folder/$file", $content);
            }
        };
        $previous = fn () => Updater::previous(new ReleaseSwitch($this->dir));
        $release('current', '1.10.0');
        $this->assertNull($previous());
        $release('releases/1.11.0', '1.11.0');
        $this->assertNull($previous());
        $release('releases/1.0.9', '1.0.9');
        $this->assertNull($previous(), 'below the floor');
        $release('releases/1.2.0', '1.2.0');
        $release('releases/1.9.0', '1.9.0');
        $this->assertSame('1.9.0', $previous());
        // Half removed: better none than one that cannot finish the switch.
        unlink($this->dir.'/releases/1.9.0/public/assets/a.js');
        $this->assertNull($previous());
    }

    public function test_signature_covers_name_and_checksum(): void
    {
        $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
        mkdir($this->dir.'/resources');
        file_put_contents($this->dir.'/resources/update-key.pem', openssl_pkey_get_details($key)['key']);
        $base = base_path();
        $this->app->setBasePath($this->dir);
        try {
            $hash = str_repeat('a', 64);
            $sum = "$hash  dartstats-install-2.0.0.zip\n";
            openssl_sign($sum, $signature, $key, OPENSSL_ALGO_SHA256);
            $this->assertSame($hash, Updater::verified($sum, $signature, 'dartstats-install-2.0.0.zip'));
            foreach ([[$sum, $signature, 'dartstats-install-3.0.0.zip'], [str_replace('a', 'b', $sum), $signature, 'dartstats-install-2.0.0.zip'], [$sum, '', 'dartstats-install-2.0.0.zip']] as $case) {
                $this->assertInvalid(fn () => Updater::verified(...$case));
            }
        } finally {
            $this->app->setBasePath($base);
        }
    }

    public function test_the_published_key_is_usable(): void
    {
        $this->assertNotFalse(openssl_pkey_get_public(file_get_contents(resource_path('update-key.pem'))));
    }

    public function test_packages_cannot_write_elsewhere(): void
    {
        foreach (['../evil', 'dartstats/current/../../../evil', '/evil', 'dartstats\\evil'] as $name) {
            $zip = new ZipArchive;
            $zip->open($this->dir.'/p.zip', ZipArchive::CREATE | ZipArchive::OVERWRITE);
            $zip->addFromString('dartstats/current/release.json', '{"version":"2.0.0"}');
            $zip->addFromString($name, 'x');
            $zip->close();
            $this->assertInvalid(fn () => Updater::unpack($this->dir.'/p.zip', $this->dir.'/out', '2.0.0'));
            $this->assertDirectoryDoesNotExist($this->dir.'/out');
        }
    }

    public function test_removing_a_version_keeps_the_shared_data(): void
    {
        mkdir($this->dir.'/shared');
        mkdir($this->dir.'/old/app', 0755, true);
        file_put_contents($this->dir.'/shared/data', 'x');
        file_put_contents($this->dir.'/old/app/file', 'x');
        symlink('../shared', $this->dir.'/old/storage');
        symlink('../shared/data', $this->dir.'/old/.env');
        ReleaseSwitch::remove($this->dir.'/old');
        $this->assertDirectoryDoesNotExist($this->dir.'/old');
        $this->assertStringEqualsFile($this->dir.'/shared/data', 'x');
    }

    private function assertInvalid(callable $run): void
    {
        try {
            $run();
        } catch (ApiError $e) {
            $this->assertSame('update_invalid', $e->getMessage());

            return;
        }
        $this->fail('accepted');
    }
}

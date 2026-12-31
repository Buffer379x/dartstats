<?php

/*
 * DartStats: one-time browser installer. Part of the installation ZIP only, never of update packages.
 *
 * Safety: it asks for a code from a file outside the document root, so only somebody with access to
 * the webspace can use it. shared/.env appears as the very last step. As soon as it exists, every
 * call is refused. If the ZIP was unpacked over an existing installation, the start page finishes the
 * update and removes this file (App\Services\ReleaseSwitch).
 *
 * Has to parse on old PHP versions, so that it can say which one is needed.
 */

declare(strict_types=1);

ini_set('display_errors', '0');
umask(077);

$release = dirname(__DIR__);
$base = dirname($release);
$shared = $base.'/shared';
$codeFile = $shared.'/setup-code.txt';
$folder = basename($base);

function e($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function page(string $title, string $body, int $status = 200): void
{
    $nonce = base64_encode(random_bytes(18));
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header('Referrer-Policy: no-referrer');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex');
    header("Content-Security-Policy: default-src 'none'; style-src 'nonce-$nonce'; script-src 'nonce-$nonce'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    echo '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DartStats</title><style nonce="'.$nonce.'">
:root{color-scheme:light dark;--bg:#F4F5F6;--card:#FFF;--text:#14181F;--soft:#5A6472;--line:#D5D9DE;--accent:#078566;--on:#FFF;--bad:#B3261E}
@media(prefers-color-scheme:dark){:root{--bg:#10141C;--card:#181E27;--text:#F2F4F7;--soft:#A3ADBB;--line:#323B48;--accent:#4DE4B3;--on:#10141C;--bad:#FF8A80}}
*{box-sizing:border-box}body{margin:0;padding:24px 16px 64px;background:var(--bg);color:var(--text);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:560px;margin:0 auto}h1{font-size:28px;margin:0 0 4px}h2{font-size:18px;margin:0 0 12px}p{margin:0 0 12px}
section{background:var(--card);border-radius:14px;padding:20px;margin:16px 0}label{display:block;font-weight:600;margin:14px 0 4px}
small{display:block;color:var(--soft);font-weight:400}input:not([type=checkbox]){width:100%;min-height:44px;padding:8px 12px;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:10px}
input:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.check{display:flex;gap:10px;align-items:flex-start}.check input{width:22px;height:22px;flex:none}
button,.button{display:block;width:100%;min-height:50px;padding:12px;border:0;border-radius:12px;background:var(--accent);color:var(--on);font:inherit;font-weight:700;text-align:center;text-decoration:none;cursor:pointer}button:disabled{opacity:.6}
.bad{border-left:4px solid var(--bad)}.bad li,.bad p{color:var(--bad)}ul,ol{margin:0;padding-left:20px}li{margin:6px 0}code{font:14px/1.4 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}
</style></head><body><main><h1>DartStats</h1><p>'.e($title).'</p>'.$body.'</main><script nonce="'.$nonce.'">document.querySelector("form")?.addEventListener("submit",function(){var b=this.querySelector("button");b.disabled=true;b.textContent="Wird installiert …"})</script></body></html>';
}

function stop(string $title, array $problems, int $status = 503): void
{
    page($title, '<section class="bad"><ul><li>'.implode('</li><li>', array_map('e', $problems)).'</li></ul></section>', $status);
    exit;
}

/** Values are quoted for phpdotenv: backslash, quote and dollar sign are escaped. */
function quoted(string $value): string
{
    return '"'.addcslashes($value, '\\"$').'"';
}

/** Gives a finished file its final name, without ever replacing an existing one. */
function publish(string $from, string $to): bool
{
    if (function_exists('link') && @link($from, $to)) {
        @unlink($from);

        return true;
    }
    clearstatcache();

    return ! file_exists($to) && @rename($from, $to);
}

// ---- Locked after the installation ------------------------------------------------------------
if (is_file($shared.'/.env')) {
    page('Bereits installiert', '<section><p>DartStats ist schon eingerichtet. Der Installer ist gesperrt.</p></section><a class="button" href="/">DartStats öffnen</a>', 403);
    exit;
}

$secure = (($_SERVER['HTTPS'] ?? '') !== '' && strtolower($_SERVER['HTTPS']) !== 'off')
    || strtolower($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
if (! $secure) {
    stop('Installation', ['Diese Seite bitte mit https:// öffnen. Vorher für die Domain ein SSL-Zertifikat ausstellen, sonst gehen Passwörter unverschlüsselt über die Leitung.'], 403);
}

// ---- Requirements -----------------------------------------------------------------------------
$problems = [];
if (PHP_VERSION_ID < 80300) {
    $problems[] = 'PHP 8.3 oder neuer wird gebraucht, aktiv ist '.PHP_VERSION.'. Bitte bei den PHP-Einstellungen der Domain umstellen.';
}
foreach (['ctype', 'curl', 'dom', 'fileinfo', 'filter', 'hash', 'mbstring', 'openssl', 'pcre', 'pdo', 'pdo_mysql', 'session', 'tokenizer', 'xml', 'zip'] as $extension) {
    if (! extension_loaded($extension)) {
        $problems[] = "Die PHP-Erweiterung $extension fehlt.";
    }
}
if (! function_exists('symlink')) {
    $problems[] = 'Die PHP-Funktion symlink ist gesperrt. Bitte die Installation per SSH nehmen.';
}
if (! @is_dir($base) || ! @is_file($release.'/vendor/autoload.php')) {
    $problems[] = 'Kein Zugriff auf den Ordner über dem Document Root. In den PHP-Einstellungen open_basedir auf die Variante mit {WEBSPACEROOT} stellen und prüfen, ob das ZIP vollständig entpackt wurde.';
} elseif (! @is_dir($shared) && ! @mkdir($shared, 0700)) {
    $problems[] = "Der Ordner $folder/shared lässt sich nicht anlegen.";
} elseif (! is_writable($shared) || ! is_writable($release) || ! is_writable($release.'/bootstrap/cache')) {
    $problems[] = "PHP darf im Ordner $folder nicht schreiben.";
}
$codeFormat = '/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/D';
if (! $problems && is_file($codeFile) && fileowner($codeFile) === fileowner(__FILE__) && ! preg_match($codeFormat, trim((string) file_get_contents($codeFile)))) {
    @unlink($codeFile);
}
if (! $problems && ! is_file($codeFile)) {
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $code = '';
    for ($i = 0; $i < 16; $i++) {
        $code .= ($i && $i % 4 === 0 ? '-' : '').$alphabet[random_int(0, 31)];
    }
    // Complete before it gets its name. link() fails if another visit was faster.
    $temporary = $codeFile.'.'.bin2hex(random_bytes(6));
    if (@file_put_contents($temporary, $code."\n") === strlen($code) + 1) {
        publish($temporary, $codeFile);
    }
    @unlink($temporary);
    clearstatcache();
}
if (! $problems && ! is_file($codeFile)) {
    $problems[] = "Die Datei $folder/shared/setup-code.txt lässt sich nicht anlegen. Ist der Speicherplatz voll?";
}
if (! $problems && fileowner($codeFile) !== fileowner(__FILE__)) {
    @unlink($codeFile); // Nobody else could read or replace it.
    $problems[] = 'PHP läuft unter einem anderen Benutzer als die Dateien gehören. Bitte die Installation per SSH nehmen.';
}
if ($problems) {
    stop('Vor der Installation fehlt noch etwas', $problems);
}

// ---- Form -------------------------------------------------------------------------------------
$host = preg_match('/^[A-Za-z0-9.-]+(:\d+)?$/D', $_SERVER['HTTP_HOST'] ?? '') ? $_SERVER['HTTP_HOST'] : '';
$defaults = [
    'code' => '', 'url' => $host ? 'https://'.$host : '', 'db_host' => 'localhost', 'db_name' => '', 'db_user' => '', 'db_pass' => '',
    'prefix' => 'dartstats_', 'username' => '', 'name' => '', 'password' => '', 'repeat' => '', 'reuse' => '',
];
$in = [];
foreach ($defaults as $key => $default) {
    $value = $_POST[$key] ?? $default;
    $in[$key] = is_string($value) ? $value : '';
    if (! in_array($key, ['db_pass', 'password', 'repeat'], true)) {
        $in[$key] = trim($in[$key]);
    }
}

function form(array $in, array $errors, string $folder, bool $askReuse): void
{
    $field = function (string $key, string $label, string $help = '', string $type = 'text', string $more = '') use ($in) {
        // Passwords are never sent back.
        $value = $type === 'password' ? '' : ' value="'.e($in[$key]).'"';

        return '<label for="'.$key.'">'.e($label).($help !== '' ? '<small>'.e($help).'</small>' : '').'</label><input id="'.$key.'" name="'.$key.'" type="'.$type.'"'.$value.' '.$more.'>';
    };
    $plain = 'required autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off"';
    $body = '';
    if ($errors) {
        $body .= '<section class="bad" role="alert"><ul><li>'.implode('</li><li>', array_map('e', $errors)).'</li></ul></section>';
    }
    $body .= '<form method="post" action="install.php"><section><h2>1. Zugriff bestätigen</h2><p>Öffne im Dateimanager die Datei <code>'.e($folder).'/shared/setup-code.txt</code> und trage den Code ein. So kann nur einrichten, wer Zugriff auf den Webspace hat.</p>'
        .$field('code', 'Code', '', 'text', $plain).'</section>'
        .'<section><h2>2. Adresse und Datenbank</h2>'
        .$field('url', 'Adresse der App', '', 'url', $plain)
        .$field('db_host', 'Datenbank-Server', 'Steht im Control Panel bei der Datenbank, gegebenenfalls mit Port (Server:Port)', 'text', $plain)
        .$field('db_name', 'Datenbank-Name', '', 'text', $plain)
        .$field('db_user', 'Datenbank-Benutzer', '', 'text', $plain)
        .$field('db_pass', 'Datenbank-Passwort', '', 'password', 'autocomplete="off"')
        .$field('prefix', 'Präfix für alle Tabellen', 'Trennt DartStats von anderen Tabellen in derselben Datenbank. Kleinbuchstaben, Ziffern und _, höchstens 16 Zeichen, leer für keins', 'text', 'autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="16" pattern="[a-z][a-z0-9_]*"');
    if ($askReuse) {
        $body .= '<label class="check"><input type="checkbox" name="reuse" value="1"><span>Vorhandene DartStats-Tabellen mit diesem Präfix weiter benutzen</span></label>';
    }
    $body .= '</section><section><h2>3. Administrator</h2>'
        .$field('username', 'Benutzername', 'Buchstaben, Ziffern, Punkt, _ und -', 'text', 'required maxlength="64" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username"')
        .$field('name', 'Anzeigename', '', 'text', 'required maxlength="100"')
        .$field('password', 'Passwort', 'Mindestens 10 Zeichen', 'password', 'required minlength="10" autocomplete="new-password"')
        .$field('repeat', 'Passwort wiederholen', '', 'password', 'required minlength="10" autocomplete="new-password"')
        .'</section><button type="submit">Installieren</button></form>';
    page('Installation', $body, $errors ? 422 : 200);
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    form($in, [], $folder, false);
    exit;
}

$expected = trim((string) file_get_contents($codeFile));
$given = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $in['code']));
if (! preg_match($codeFormat, $expected) || ! hash_equals(str_replace('-', '', $expected), $given)) {
    form($in, ['Der Code stimmt nicht. Er steht in der Datei '.$folder.'/shared/setup-code.txt.'], $folder, false);
    exit;
}

// ---- Validation -------------------------------------------------------------------------------
$errors = [];
$in['url'] = rtrim($in['url'], '/');
if (! preg_match('#^https://[A-Za-z0-9.-]+(:\d+)?$#D', $in['url'])) {
    $errors[] = 'Die Adresse muss mit https:// beginnen und darf keinen Pfad enthalten.';
}
$dbHost = $in['db_host'];
$dbPort = '3306';
if (preg_match('/^([^:]+):(\d+)$/D', $dbHost, $m)) {
    $dbHost = $m[1];
    $dbPort = $m[2];
}
if (! preg_match('/^[A-Za-z0-9._-]+$/D', $dbHost) || $in['db_name'] === '' || $in['db_user'] === '' || strpbrk($in['db_name'], ";\r\n\0") !== false
    || preg_match('/[\r\n\0]/', $in['db_user'].$in['db_pass'])) {
    $errors[] = 'Die Angaben zur Datenbank sind unvollständig oder enthalten ungültige Zeichen.';
}
if ($in['prefix'] !== '') {
    $in['prefix'] = rtrim($in['prefix'], '_').'_';
    if (! preg_match('/^[a-z][a-z0-9_]{0,15}$/D', $in['prefix'])) {
        $errors[] = 'Präfix: Kleinbuchstaben, Ziffern und _, mit einem Buchstaben am Anfang, mit dem abschließenden _ höchstens 16 Zeichen.';
    }
}
if (! preg_match('/^[A-Za-z0-9._-]{1,64}$/D', $in['username'])) {
    $errors[] = 'Benutzername: nur Buchstaben, Ziffern, Punkt, _ und -.';
}
if ($in['name'] === '' || mb_strlen($in['name']) > 100) {
    $errors[] = 'Bitte einen Anzeigenamen mit höchstens 100 Zeichen angeben.';
}
if (mb_strlen($in['password']) < 10 || strlen($in['password']) > 72 || strpos($in['password'], "\0") !== false) {
    $errors[] = 'Das Passwort muss 10 bis 72 Zeichen lang sein.';
} elseif ($in['password'] !== $in['repeat']) {
    $errors[] = 'Die Passwörter sind verschieden.';
}
$existing = false;
if (! $errors) {
    try {
        $db = new PDO("mysql:host=$dbHost;port=$dbPort;dbname={$in['db_name']}", $in['db_user'], $in['db_pass'], [PDO::ATTR_TIMEOUT => 5]);
        $query = $db->prepare('select count(*) from information_schema.tables where table_schema = database() and table_name in (?, ?, ?)');
        $query->execute([$in['prefix'].'migrations', $in['prefix'].'users', $in['prefix'].'matches']);
        $existing = $query->fetchColumn() > 0;
        $db = $query = null;
        if ($existing && $in['reuse'] !== '1') {
            $errors[] = "In dieser Datenbank gibt es schon Tabellen wie „{$in['prefix']}users“. Bitte ein anderes Präfix wählen. Gehören sie zu einer früheren oder abgebrochenen DartStats-Installation, setze den Haken unter dem Präfix.";
        }
    } catch (PDOException $exception) {
        $hints = [1045 => 'Benutzer oder Passwort falsch', 1044 => 'der Benutzer darf nicht auf diese Datenbank zugreifen', 1049 => 'diese Datenbank gibt es nicht', 2002 => 'Server nicht erreichbar'];
        $errors[] = 'Keine Verbindung zur Datenbank: '.($hints[$exception->getCode()] ?? 'unbekannter Fehler').' (Fehlercode '.$exception->getCode().').';
    }
}
if ($errors) {
    form($in, $errors, $folder, $existing);
    exit;
}

// ---- Installation -----------------------------------------------------------------------------
ignore_user_abort(true);
@set_time_limit(180);
$lock = fopen($shared.'/.install-lock', 'c');
if (! $lock || ! flock($lock, LOCK_EX | LOCK_NB) || is_file($shared.'/.env')) {
    stop('Installation', ['Eine Installation läuft gerade. Bitte kurz warten und die Startseite öffnen.'], 409);
}
$draft = $shared.'/.env.new';
try {
    foreach (['app/private/backups', 'app/private/uploads', 'app/public', 'logs', 'framework/cache/data', 'framework/sessions', 'framework/views'] as $dir) {
        if (! is_dir("$shared/storage/$dir") && ! mkdir("$shared/storage/$dir", 0700, true)) {
            throw new RuntimeException("Ordner $folder/shared/storage/$dir lässt sich nicht anlegen.");
        }
    }
    // Relative links: SSH and the web server see the webspace under different paths.
    foreach (['.env', 'storage'] as $name) {
        if (! is_link("$release/$name") && ! symlink("../shared/$name", "$release/$name")) {
            throw new RuntimeException("Der Verweis $folder/current/$name lässt sich nicht anlegen.");
        }
    }
    $php = '/usr/local/php'.PHP_MAJOR_VERSION.PHP_MINOR_VERSION.'/bin/php';
    $conf = "PHP_BIN=$php\nSWITCH_MODE=rename\nKEEP_RELEASES=3\n";
    if (! is_file($base.'/deploy.conf') && file_put_contents($base.'/deploy.conf', $conf) !== strlen($conf)) {
        @unlink($base.'/deploy.conf');
        throw new RuntimeException("Die Datei $folder/deploy.conf lässt sich nicht schreiben.");
    }
    $env = "APP_NAME=DartStats\nAPP_ENV=production\nAPP_DEBUG=false\n"
        .'APP_KEY=base64:'.base64_encode(random_bytes(32))."\nAPP_URL={$in['url']}\n\n"
        ."DB_CONNECTION=mysql\nDB_HOST=".quoted($dbHost)."\nDB_PORT=$dbPort\nDB_DATABASE=".quoted($in['db_name'])
        ."\nDB_USERNAME=".quoted($in['db_user'])."\nDB_PASSWORD=".quoted($in['db_pass'])
        ."\n# Nach der Installation nicht mehr ändern, siehe docs/BACKUP-RESTORE.md\nDB_PREFIX={$in['prefix']}\n\n"
        ."SESSION_DRIVER=database\nCACHE_STORE=database\nQUEUE_CONNECTION=sync\nLOG_CHANNEL=daily\nLOG_LEVEL=warning\n\n"
        ."# Für die Anzeige verfügbarer Updates, siehe docs/UPDATE-GUIDE.md\nGITHUB_REPOSITORY=\nGITHUB_TOKEN=\n";
    if (file_put_contents($draft, $env) !== strlen($env)) {
        throw new RuntimeException('Die Konfiguration lässt sich nicht schreiben.');
    }

    require $release.'/vendor/autoload.php';
    $app = require $release.'/bootstrap/app.php';
    $app->useEnvironmentPath($shared);
    $app->loadEnvironmentFrom('.env.new');
    $kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
    $kernel->bootstrap();
    if ($kernel->call('dartstats:tables') !== 0) {
        throw new RuntimeException('Die Tabellen konnten nicht angelegt werden. '.trim($kernel->output()));
    }
    $kernel->call('dartstats:install', ['--needed' => true]);
    $created = trim($kernel->output()) === 'yes';
    if ($created && $kernel->call('dartstats:install', [
        '--username' => $in['username'], '--name' => $in['name'], '--password' => $in['password'], '--no-interaction' => true,
    ]) !== 0) {
        throw new RuntimeException('Der Administrator konnte nicht angelegt werden. Bitte Benutzername und Passwort prüfen.');
    }

    $info = json_decode((string) file_get_contents($release.'/release.json'), true);
    file_put_contents($shared.'/storage/app/private/deployments.jsonl', json_encode([
        'version' => $info['version'] ?? '', 'previous' => null, 'action' => 'deploy', 'status' => 'success', 'message' => null, 'at' => gmdate('Y-m-d\TH:i:s\Z'),
    ])."\n", FILE_APPEND | LOCK_EX);
    // Part of the ZIP for the case that it is unpacked over an existing installation.
    @unlink($shared.'/storage/framework/maintenance.php');
    clearstatcache();
    if (is_file($shared.'/storage/framework/maintenance.php')) {
        throw new RuntimeException('Die Datei shared/storage/framework/maintenance.php lässt sich nicht löschen.');
    }
    // Last step: from here on the installer is locked.
    if (! publish($draft, $shared.'/.env')) {
        throw new RuntimeException('Die Konfiguration lässt sich nicht aktivieren.');
    }
} catch (Throwable $exception) {
    @unlink($draft);
    // The message of a query exception contains the values, the one behind it does not.
    $reason = $exception instanceof PDOException && $exception->getPrevious() ? $exception->getPrevious()->getMessage() : $exception->getMessage();
    error_log('DartStats installer: '.$reason);
    form($in, ['Die Installation wurde abgebrochen: '.mb_substr($reason, 0, 400), 'Es ist noch nichts freigeschaltet. Nach der Korrektur einfach noch einmal starten.'], $folder, true);
    exit;
}
@unlink($codeFile);
@unlink($shared.'/.install-lock');
$removed = @unlink(__FILE__);

page('Installation abgeschlossen', '<section><h2>Jetzt noch</h2><ol>'
    .($created ? '' : '<li>In den vorhandenen Tabellen gibt es schon einen Administrator. Der bisherige Zugang gilt weiter, die Angaben aus dem Formular wurden nicht benutzt.</li>')
    .'<li>Im Control Panel eine geplante Aufgabe anlegen, alle 5 Minuten oder stündlich. Sie sorgt für die täglichen Backups:<br><code>'.e("$php $folder/current/artisan schedule:run").'</code></li>'
    .'<li>Den Wert <code>APP_KEY</code> aus <code>'.e($folder).'/shared/.env</code> im Passwortmanager sichern.</li></ol></section>'
    .'<p>'.($removed ? 'Der Installer hat sich gelöscht.' : 'Der Installer ist gesperrt, ließ sich aber nicht löschen. Bitte <code>'.e($folder).'/current/public/install.php</code> entfernen.').'</p>'
    .'<a class="button" href="/">DartStats öffnen</a>');

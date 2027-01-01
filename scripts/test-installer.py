#!/usr/bin/env python3
"""First installation in the browser and over SSH, in a database that already holds foreign tables.

Needs dist/ from scripts/build-release.sh and an empty MariaDB or MySQL database:
  DB_HOST=127.0.0.1 DB_PORT=3306 DB_DATABASE=dartstats DB_USERNAME=root DB_PASSWORD=... \
    scripts/test-installer.py 1.2.3
"""
import html, http.cookiejar, json, os, pty, re, select, shutil, signal, stat, subprocess, sys, tempfile, time
import urllib.error, urllib.parse, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION = sys.argv[1]
PHP = shutil.which('php')
DB = {key: os.environ['DB_' + key] for key in ('HOST', 'PORT', 'DATABASE', 'USERNAME', 'PASSWORD')}
PORT = 8123
URL = f'http://127.0.0.1:{PORT}'


def ok(text): print('ok -', text, flush=True)


def check(value, text):
    if not value:
        sys.exit(f'TEST FAILED: {text}')


def sql(statement, *_):
    code = '''$db = new PDO("mysql:host=".getenv("H").";port=".getenv("P").";dbname=".getenv("D"), getenv("U"), getenv("W"));
      $q = $db->query($argv[1]); echo json_encode($q->columnCount() ? $q->fetchAll(PDO::FETCH_NUM) : []);'''
    env = {**os.environ, 'H': DB['HOST'], 'P': DB['PORT'], 'D': DB['DATABASE'], 'U': DB['USERNAME'], 'W': DB['PASSWORD']}
    return json.loads(subprocess.run([PHP, '-r', code, statement], env=env, check=True, capture_output=True, text=True).stdout)


def tables(): return {row[0] for row in sql('show tables')}


FOREIGN = [['1', 'mine']]


def foreign_untouched():
    rows = [[str(v) for v in row] for row in sql('select id, name from users')]
    check(rows == FOREIGN and sql('select count(*) from migrations')[0][0] in (0, '0'), 'foreign tables were changed')


def request(path, data=None, https=True, opener=urllib.request.build_opener()):
    headers = {'X-Forwarded-Proto': 'https'} if https else {}
    body = None
    if data and path.startswith('/api/'):
        body = json.dumps(data).encode()
        headers['Content-Type'] = 'application/json'
    elif data:
        body = urllib.parse.urlencode(data).encode()
    try:
        with opener.open(urllib.request.Request(URL + path, body, headers), timeout=120) as answer:
            return answer.status, answer.read().decode(), answer.url
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode(), error.url


def unpack(target):
    with zipfile.ZipFile(ROOT / f'dist/dartstats-install-{VERSION}.zip') as archive:
        archive.extractall(target)
    return target / 'dartstats'


def terminal(command, answers):
    """Runs a command in a terminal and answers its questions. answers: [(question, answer)]"""
    pid, fd = pty.fork()
    if pid == 0:
        os.execv(command[0], command)
    output, seen, waiting = '', 0, list(answers)
    end = time.time() + 240
    while time.time() < end:
        if select.select([fd], [], [], 1)[0]:
            try:
                chunk = os.read(fd, 65536)
            except OSError:
                break
            if not chunk:
                break
            output += chunk.decode(errors='replace')
        if waiting and waiting[0][0] in output[seen:]:
            seen = output.index(waiting[0][0], seen) + len(waiting[0][0])
            os.write(fd, (waiting.pop(0)[1] + '\n').encode())
    else:
        os.kill(pid, signal.SIGKILL)
    code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
    check(code == 0 and not waiting, f'{command} ended with {code}, open questions {[question for question, _ in waiting]}:\n{output}')
    return output


def browser(work):
    base = unpack(work / 'browser')
    public = base / 'current/public'
    server = subprocess.Popen(
        [PHP, '-d', 'opcache.enable_cli=0', '-S', f'127.0.0.1:{PORT}', '-t', str(public), str(router(work))],
        env={**os.environ, 'DARTSTATS_DOWNLOADS': f'http://127.0.0.1:{PORT + 1}'}, stdout=subprocess.DEVNULL, stderr=open(work / 'server.log', 'w'))
    try:
        time.sleep(1.5)
        status, body, _ = request('/', https=False)
        check(status == 403 and '<form' not in body, 'installer works without https')
        check(not (base / 'shared/setup-code.txt').exists(), 'code written before the checks')

        status, body, url = request('/')
        check(status == 200 and url.endswith('/install.php') and '<form' in body, 'start page does not lead to the installer')
        code_file = base / 'shared/setup-code.txt'
        code_file.write_text('')
        request('/install.php')
        code = code_file.read_text().strip()
        check(code not in body and stat.S_IMODE(code_file.stat().st_mode) == 0o600, 'code leaked')
        form = {
            'code': 'AAAA-AAAA-AAAA-AAAA', 'url': 'https://localhost', 'db_host': f"{DB['HOST']}:{DB['PORT']}", 'db_name': DB['DATABASE'],
            'db_user': DB['USERNAME'], 'db_pass': DB['PASSWORD'], 'prefix': 'darts', 'username': 'admin', 'name': 'Änne <b>',
            'password': 'only-for-this-test', 'repeat': 'only-for-this-test',
        }
        before = tables()
        status, body, _ = request('/install.php', form)
        check(status == 422 and 'Code stimmt nicht' in body and tables() == before, 'wrong code accepted')
        form['code'] = code
        status, body, _ = request('/install.php', {**form, 'db_pass': 'wrong'})
        check(status == 422 and '1045' in body and 'only-for-this-test' not in body, 'wrong database password')
        status, body, _ = request('/install.php', {**form, 'prefix': ''})
        check(status == 422 and 'anderes Präfix' in body, 'foreign tables not noticed')
        check(tables() == before and not (base / 'shared/.env').exists(), 'refused input changed something')
        ok('installer asks for the code and checks the input')

        # A foreign table that happens to carry our prefix is found before anything is created.
        sql('create table darts_sessions (id int)')
        status, body, _ = request('/install.php', form)
        check(status == 422 and 'darts_sessions' in body and 'darts_users' not in tables(), 'foreign table with our prefix')
        sql('drop table darts_sessions')

        # Interrupted between two tables of one migration: MySQL keeps the first ones.
        broken = base / 'current/database/migrations/2026_12_30_000000_create_dartstats_tables.php'
        original = broken.read_text()
        broken.write_text(original.replace("Schema::create('matches'", "throw new RuntimeException('broken on purpose'); Schema::create('matches'"))
        status, body, _ = request('/install.php', form)
        check(status == 422 and 'broken on purpose' in body and not list((base / 'shared').glob('.env*')), 'failed installation left a configuration')
        check('darts_players' in tables() and 'darts_matches' not in tables(), 'the migration was not interrupted')
        broken.write_text(original)
        ok('a failed installation can be repeated')

        status, body, _ = request('/install.php', {**form, 'reuse': '1'})
        check(status == 200 and 'schedule:run' in body, f'installation failed: {html.unescape(re.sub("<[^>]+>", " ", body))[-900:]}')
        check(not (public / 'install.php').exists() and not code_file.exists(), 'installer did not remove itself')
        check(stat.S_IMODE((base / 'shared/.env').stat().st_mode) == 0o600, 'configuration readable by others')
        check('dartsusers' not in tables() and 'darts_users' in tables(), 'prefix missing')
        foreign_untouched()
        status, body, _ = request('/api/v1/health')
        check(status == 200 and json.loads(body)['version'] == VERSION, 'app unhealthy')
        login(form['username'], form['password'])
        ok('browser installation')

        update_in_app(work, base, form)
    finally:
        server.terminate()
        server.wait()
    return base


def router(work):
    """Sends requests to index.php of the version that is active at that moment."""
    file = work / 'router.php'
    file.write_text('''<?php
      $file = $_SERVER["DOCUMENT_ROOT"].parse_url($_SERVER["REQUEST_URI"], PHP_URL_PATH);
      if (is_file($file)) return false;
      chdir($_SERVER["DOCUMENT_ROOT"]);
      $_SERVER["SCRIPT_NAME"] = "/index.php";
      $_SERVER["SCRIPT_FILENAME"] = $_SERVER["DOCUMENT_ROOT"]."/index.php";
      require $_SERVER["DOCUMENT_ROOT"]."/index.php";''')
    return file


def login(username, password):
    jar = http.cookiejar.CookieJar()
    # Session cookies are "secure", the test server speaks plain http.
    jar.set_policy(http.cookiejar.DefaultCookiePolicy(secure_protocols=('http', 'https')))
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    request('/api/v1/session', opener=opener)
    token = next((urllib.parse.unquote(c.value) for c in jar if c.name == 'XSRF-TOKEN'), '')
    opener.addheaders = [('X-XSRF-TOKEN', token), ('Accept', 'application/json')]
    status, body, _ = request('/api/v1/login', {'username': username, 'password': password, 'remember': False}, opener=opener)
    check(status < 300, f'login failed: {status} {body[:300]}')

    def call(path, data=None):
        # Laravel renews the token with the session.
        value = next(urllib.parse.unquote(c.value) for c in jar if c.name == 'XSRF-TOKEN')
        opener.addheaders = [('X-XSRF-TOKEN', value), ('Accept', 'application/json')]
        status, body, _ = request('/api/v1' + path, data, opener=opener)
        return status, json.loads(body) if body.startswith(('{', '[')) else body
    return call


def update_in_app(work, base, form):
    """The button in the app: signed packages only, and back to the old version if the new one fails."""
    current = base / 'current'
    key = work / 'key.pem'
    subprocess.run(['openssl', 'ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', key], check=True)
    public_key = subprocess.run(['openssl', 'ec', '-in', key, '-pubout'], check=True, capture_output=True).stdout
    (current / 'resources/update-key.pem').write_bytes(public_key)
    web = work / 'releases'

    def package(version, change=None, inner=None, signed_with=key):
        tree = work / f"tree_{version.replace('.', '_')}"
        unpack(tree)
        release = tree / 'dartstats/current'
        (release / 'resources/update-key.pem').write_bytes(public_key)
        info = release / 'release.json'
        info.write_text(info.read_text().replace(f'"{VERSION}"', f'"{inner or version}"'))
        if change:
            change(release)
        folder = web / f'v{version}'
        folder.mkdir(parents=True)
        name = f'dartstats-install-{version}.zip'
        with zipfile.ZipFile(folder / name, 'w', zipfile.ZIP_DEFLATED, compresslevel=1) as archive:
            for file in sorted(tree.rglob('*')):
                archive.write(file, file.relative_to(tree))
        digest = subprocess.run(['sha256sum', name], cwd=folder, check=True, capture_output=True).stdout
        (folder / f'{name}.sha256').write_bytes(digest)
        subprocess.run(['openssl', 'dgst', '-sha256', '-sign', signed_with, '-out', folder / f'{name}.sha256.sig', folder / f'{name}.sha256'], check=True)
        shutil.rmtree(tree)
        return folder / name

    def broken(file): return lambda release: (release / file).write_text('<?php this does not parse')

    def active(): return json.loads((current / 'release.json').read_text())['version']

    def finished():
        for _ in range(60):
            status, body, _ = request('/api/v1/health')
            if status == 200:
                return json.loads(body)['version']
            time.sleep(0.5)
        sys.exit(f"TEST FAILED: the app does not come back\n{(work / 'server.log').read_text()[-3000:]}")

    def history(): return json.loads((base / 'shared/storage/app/private/deployments.jsonl').read_text().splitlines()[-1])

    def clean():
        private = base / 'shared/storage/app/private'
        check(not (private / 'update.json').exists() and not os.path.lexists(base / '.deploy-lock') and not (base / '.switching').exists()
              and not (base / 'shared/storage/framework/down').exists() and not list((base / 'releases').glob('.new-*')), 'update left something behind')
        check((base / 'shared/.env').is_file() and (current / '.env').resolve() == (base / 'shared/.env').resolve() and (current / 'storage').resolve() == (base / 'shared/storage').resolve(), 'shared data')

    web.mkdir()
    files = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT + 1), '--bind', '127.0.0.1', '--directory', str(web)],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        call = login(form['username'], form['password'])
        check(call('/admin/updates/install', {'version': '99.1.0'})[1]['code'] == 'password_confirmation_required', 'update without the password')
        check(call('/me/confirm-password', {'password': form['password']})[0] == 204, 'confirm')
        foreign = work / 'foreign.pem'
        subprocess.run(['openssl', 'ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', foreign], check=True)
        package('99.1.1', signed_with=foreign)
        tampered = package('99.1.2')
        tampered.write_bytes(tampered.read_bytes() + b'x')
        package('99.1.3', inner='99.0.9')
        package('99.1.4', broken('public/index.php'))
        package('99.1.6', lambda release: shutil.rmtree(release / 'public/assets'))
        package('99.1.7', lambda release: (release / 'public/index.php').write_text(''))
        package('99.1.8', lambda release: (release / 'app/Services/ReleaseSwitch.php').write_text('no code'))
        for version, code in [('99.1.1', 'update_invalid'), ('99.1.2', 'update_invalid'), ('99.1.3', 'update_invalid'), ('99.1.4', 'update_invalid'), ('99.1.6', 'update_invalid'),
                              ('99.1.7', 'update_invalid'), ('99.1.8', 'update_invalid'),
                              ('99.1.9', 'update_download_failed'), ('0.0.1', 'update_not_newer'), ('99.9.9-pl.1', 'validation_failed'), ('../../x', 'validation_failed')]:
            sql('delete from darts_cache')  # more attempts than the limit per minute
            status, body = call('/admin/updates/install', {'version': version})
            check(status in (409, 422) and body['code'] == code, f'{version}: {status} {body}')
            check(active() == VERSION and finished() == VERSION, 'refused package changed something')
            clean()
        ok('update in the app refuses foreign, changed and older packages')

        def migration(code): return lambda release: (release / f'database/migrations/2099_01_01_000000_{release.parent.parent.name}.php').write_text(
            '<?php\nreturn new class extends Illuminate\\Database\\Migrations\\Migration { public function up(): void { ' + code + ' } };')
        backups = len(list((base / 'shared/storage/app/private/backups').glob('*pre-update*')))
        package('99.2.0', migration("Illuminate\\Support\\Facades\\Schema::table('settings', fn ($t) => $t->string('extra')->nullable());"))
        status, body = call('/admin/updates/install', {'version': '99.2.0'})
        check(status == 202, f'update: {status} {body}')
        check(finished() == '99.2.0' and active() == '99.2.0', 'update not active')
        check(sql("show columns from darts_settings like 'extra'") and history()['status'] == 'success', 'migration did not run')
        check(len(list((base / 'shared/storage/app/private/backups').glob('*pre-update*'))) == backups + 1, 'no backup')
        check((base / 'releases' / VERSION / 'release.json').is_file(), 'old version gone')
        check(call('/admin/updates')[1]['canInstall'] is True, 'session lost')
        clean()
        foreign_untouched()
        ok('update in the app')

        # And back again, without a download.
        def back(version):
            sql('delete from darts_cache')  # more attempts than the limit per minute
            call('/me/confirm-password', {'password': form['password']})
            return call('/admin/updates/rollback', {'version': version})
        check(call('/admin/updates')[1]['previous'] == VERSION, 'previous version not offered')
        for version in ['99.2.0', '99.1.9', '0.0.1']:
            status, body = back(version)
            check((status, body['code']) == (409, 'rollback_unavailable'), f'back to {version}: {status} {body}')
        check(finished() == active() == '99.2.0', 'refused way back changed something')
        clean()
        config = base / 'releases' / VERSION / 'config/app.php'
        kept = config.read_text()
        config.write_text('<?php this does not parse')
        check(back(VERSION)[0] == 202 and finished() == active() == '99.2.0', 'stayed on a version that does not start')
        check(history() | {'at': 0, 'message': 0} == {'version': VERSION, 'previous': '99.2.0', 'action': 'rollback', 'status': 'failed', 'at': 0, 'message': 0}, f'{history()}')
        check(config.is_file(), 'the version before was deleted')
        clean()
        config.write_text(kept)
        check(back(VERSION)[0] == 202 and finished() == active() == VERSION, 'not back')
        check(history()['action'] == 'rollback' and history()['status'] == 'success' and sql("show columns from darts_settings like 'extra'"), f'{history()}')
        check((base / 'releases/99.2.0').is_dir() and call('/admin/updates')[1]['previous'] is None, 'after the way back')
        clean()
        foreign_untouched()
        status, body = call('/admin/updates/install', {'version': '99.2.0'})
        check(status == 202 and finished() == active() == '99.2.0', f'update after the way back: {status} {body}')
        clean()
        ok('back to the version before, and forward again')

        for version, change in [('99.3.0', migration('throw new RuntimeException("broken on purpose");')), ('99.3.1', broken('config/app.php')),
                                ('99.3.2', broken('app/Http/Controllers/SessionController.php')), ('99.3.3', lambda release: (release / 'vendor/composer/autoload_real.php').unlink()),
                                ('99.3.4', migration('exit;'))]:
            package(version, change)
            sql('delete from darts_cache')  # more attempts than the limit per minute
            call('/me/confirm-password', {'password': form['password']})
            status, body = call('/admin/updates/install', {'version': version})
            check(status == 202, f'{version}: {status} {body}')
            check(finished() == '99.2.0' and active() == '99.2.0', f'{version} was not replaced, active is {active()}: {history()}\n' + (work / 'server.log').read_text()[-1500:])
            check(history()['status'] == 'failed' and history()['version'] == version and not (base / 'releases' / version).exists(), f'{version}: {history()}')
            clean()
        foreign_untouched()
        ok('a version that does not work is replaced by the old one')

        # Killed at different points.
        private = base / 'shared/storage/app/private'
        (private / 'update.json').write_text('{"from":"99.2.0","to":"99.4.0"}')
        (base / 'shared/storage/framework/down').write_text('{}')
        (base / '.deploy-lock').symlink_to('web')
        check(finished() == '99.2.0', 'interrupted before the switch')
        clean()
        shutil.copytree(current, base / 'releases/99.1.5', symlinks=True)
        old = base / 'releases/99.1.5/release.json'
        old.write_text(old.read_text().replace('99.2.0', '99.1.5'))
        (private / 'update.json').write_text('{"from":"99.1.5","to":"99.2.0","attempts":2}')
        check(finished() == '99.1.5' and (base / 'shared/.env').is_file(), 'killed again and again')
        clean()
        # Below the floor there is no way back once the migration has started, even in a later request.
        floor = current / 'database/rollback-floor'
        kept = floor.read_text()
        floor.write_text('99.1.5\n')
        shutil.copytree(current, base / 'releases/99.1.4', symlinks=True)
        (private / 'update.json').write_text('{"from":"99.1.4","to":"99.1.5","attempts":2,"migrating":true}')
        check(request('/api/v1/health')[0] == 503 and active() == '99.1.5', 'back below the floor')
        check(json.loads((private / 'update.json').read_text())['blocked'] is True, 'not blocked')
        # Nor to a version that is not named.
        (private / 'update.json').write_text('{"from":"","to":"99.1.5","attempts":2}')
        check(request('/api/v1/health')[0] == 503 and active() == '99.1.5' and (base / 'releases/99.1.4').is_dir(), 'back to nothing')
        (private / 'update.json').unlink()
        shutil.rmtree(base / 'releases/99.1.4')
        floor.write_text(kept)
        # A lock left over from a killed request does not stand in the way.
        (base / '.deploy-lock').symlink_to('web')
        ok('interrupted updates are repaired')

        # The SSH script is at work: nothing may happen next to it.
        package('99.4.1')
        (base / '.deploy-lock').unlink()
        (base / '.deploy-lock').mkdir()
        call('/me/confirm-password', {'password': form['password']})
        (base / 'releases/99.4.1').mkdir()
        status, body = call('/admin/updates/install', {'version': '99.4.1'})
        check((status, body['code']) == (409, 'update_running') and finished() == active() == '99.1.5', 'update next to dartstats-deploy')
        check((base / '.deploy-lock').is_dir() and (base / 'releases/99.4.1').is_dir(), 'folders of dartstats-deploy removed')
        (base / 'releases/99.4.1').rmdir()
        (base / '.deploy-lock').rmdir()
        clean()
        ok('no update while dartstats-deploy is running')

        # Without a working button: the ZIP unpacked over the installation. The first one does not work.
        package('99.4.9', migration('throw new RuntimeException("broken on purpose");'))
        package('99.5.0', lambda release: (release / 'database/migrations/2099_01_01_000000_tree_99_4_9.php').write_text(
            '<?php\nreturn new class extends Illuminate\\Database\\Migrations\\Migration { public function up(): void {} };'))
        # The history, which 99.1.5 above is not part of, tells the version before.
        stored = set((private / 'backups').glob('*pre-update*'))
        with zipfile.ZipFile(ROOT / f'dist/dartstats-install-{VERSION}.zip') as archive:
            names = [name for name in archive.namelist() if not name.endswith('/')]
            check(names[0].endswith('framework/maintenance.php') and names[-1].endswith('public/install.php'), 'order in the ZIP')
        with zipfile.ZipFile(web / 'v99.4.9/dartstats-install-99.4.9.zip') as archive:
            archive.extractall(base.parent)
        for _ in range(60):
            if (private / 'update.json').exists() and json.loads((private / 'update.json').read_text()).get('migrating'):
                break
            check(request('/api/v1/health')[0] == 503, 'a version that does not work was opened')
            time.sleep(0.5)
        state = json.loads((private / 'update.json').read_text())
        check(state['unpacked'] and state['from'] == '99.2.0' and not (current / 'public/install.php').exists(), f'state {state}')
        # Left from before somebody went back from it.
        shutil.copytree(base / 'releases/99.2.0', base / 'releases/99.5.0', symlinks=True)
        with zipfile.ZipFile(web / 'v99.5.0/dartstats-install-99.5.0.zip') as archive:
            archive.extract(names[0], base.parent)
            state['attempts'] = 1
            (private / 'update.json').write_text(json.dumps(state))
            os.utime(private / 'update.json', (time.time() - 90, time.time() - 90))
            check(request('/api/v1/health')[0] == 503 and json.loads((private / 'update.json').read_text()) == state, 'attempt while the ZIP is being unpacked')
            check(request('/api/v1/health')[0] == 503 and request('/')[0] == 503, 'app runs while its files change')
            archive.extractall(base.parent)
        status, body, _ = request('/install.php', {**form, 'reuse': '1'})
        check(status == 403 and '<form' not in body, 'installer usable twice')
        check(finished() == '99.5.0' and not (current / 'public/install.php').exists(), 'unpacked update')
        check(not (base / 'releases/99.5.0').exists(), 'a second copy of the active version stands in the way of the next switch')
        check(history()['version'] == '99.5.0' and history()['previous'] == '99.2.0', 'history')
        new = set((private / 'backups').glob('*pre-update*')) - stored
        check(len(new) == 1, f'backups {new}')
        with zipfile.ZipFile(new.pop()) as archive:
            check(json.loads(archive.read('manifest.json'))['appVersion'] == '99.2.0', 'backup belongs to the wrong version')
        clean()
        foreign_untouched()
        login(form['username'], form['password'])
        sql('alter table darts_settings drop column extra')
        sql("delete from darts_migrations where migration like '2099%'")
        ok('update by unpacking the ZIP, installer stays locked')
    finally:
        files.terminate()
        files.wait()

def update_and_restore(base):
    """The update by hand and a restore must leave foreign tables alone too."""
    (base / 'deploy.conf').write_text(f'PHP_BIN={PHP}\nSWITCH_MODE=rename\nKEEP_RELEASES=3\n')
    package = base.parent / 'package'
    package.mkdir()
    subprocess.run(['tar', '-xzf', ROOT / f'dist/dartstats-{VERSION}.tar.gz', '-C', package], check=True)
    release = package / 'release.json'
    newer = '99.9.9'
    release.write_text(release.read_text().replace(f'"{VERSION}"', f'"{newer}"'))
    subprocess.run(['tar', '-czf', base / f'dartstats-{newer}.tar.gz', '-C', package, '.'], check=True)
    tool = str(base / 'bin/dartstats-deploy')
    result = subprocess.run(['bash', tool, 'update'], capture_output=True, text=True)
    check(result.returncode == 0 and f'{newer} ist aktiv' in result.stdout, f'update: {result.stdout}{result.stderr}')
    foreign_untouched()
    gate = subprocess.run(['bash', tool, 'gate'], env={**os.environ, 'SSH_ORIGINAL_COMMAND': 'status'}, capture_output=True, text=True)
    check(gate.returncode == 0 and newer in gate.stdout, f'gate after a ZIP installation: {gate.stderr}')
    # The names begin with the time. Older ones may come from a version that this one does not know.
    backup = max(p.name for p in (base / 'shared/storage/app/private/backups').glob('*pre-update*.zip'))
    artisan = [PHP, str(base / 'current/artisan')]
    subprocess.run([*artisan, 'dartstats:restore', backup, '--force'], check=True, capture_output=True)
    foreign_untouched()
    check(int(sql('select count(*) from darts_users')[0][0]) == 1, 'restore lost the account')
    subprocess.run([*artisan, 'migrate:fresh', '--force'], capture_output=True)
    foreign_untouched()
    check('darts_users' in tables(), 'migrate:fresh is not blocked')
    ok('update by hand and restore keep foreign tables')

    # The documented way to another prefix.
    env = base / 'shared/.env'
    subprocess.run([*artisan, 'down'], check=True, capture_output=True)
    backup = subprocess.run([*artisan, 'dartstats:backup'], check=True, capture_output=True, text=True).stdout.strip()
    env.write_text(env.read_text().replace('DB_PREFIX=darts_\n', 'DB_PREFIX=moved_\n'))
    sql('create table moved_sessions (id int)')
    check(subprocess.run([*artisan, 'dartstats:tables'], capture_output=True).returncode != 0, 'foreign table accepted')
    check(subprocess.run([*artisan, 'dartstats:restore', backup, '--force'], capture_output=True).returncode != 0, 'restore over a foreign table')
    check('moved_sessions' in tables() and 'moved_users' not in tables(), 'foreign table dropped')
    sql('drop table moved_sessions')
    subprocess.run([*artisan, 'dartstats:tables'], check=True, capture_output=True)
    subprocess.run([*artisan, 'dartstats:restore', backup, '--force'], check=True, capture_output=True)
    check(int(sql('select count(*) from moved_users')[0][0]) == 1, 'data missing under the new prefix')
    foreign_untouched()
    ok('another prefix through a backup')


def ssh(work, name, prepare, prefix):
    home = work / name
    home.mkdir()
    script = prepare(home)
    # Password prompts first get a wrong answer, then the right one.
    output = terminal(['/bin/bash', str(script), 'setup'], [
        ('Adresse der App', 'http://localhost'), ('Adresse der App', 'https://localhost/'),
        ('Datenbank-Server', f"{DB['HOST']}:{DB['PORT']}"), ('Datenbank-Name', DB['DATABASE']), ('Datenbank-Benutzer', DB['USERNAME']),
        ('Datenbank-Passwort', 'wrong'), ('Präfix', prefix),
        ('Datenbank-Server', ''), ('Datenbank-Name', ''), ('Datenbank-Benutzer', ''), ('Datenbank-Passwort', DB['PASSWORD']), ('Präfix', '-'),
        ('nein', ''),
        ('Datenbank-Server', ''), ('Datenbank-Name', ''), ('Datenbank-Benutzer', ''), ('Datenbank-Passwort', DB['PASSWORD']), ('Präfix', prefix),
        ('Benutzername (', 'admin'), ('Anzeigename', ''), ('Passwort (', 'short'), ('wiederholen', 'short'),
        ('Benutzername (', ''), ('Anzeigename', ''), ('Passwort (', 'only-for-this-test'), ('wiederholen', 'only-for-this-test'),
    ])
    base = home / 'dartstats'
    check('Fertig.' in output and f'{prefix}_users' in tables(), output)
    check([p.name for p in (base / 'shared').glob('.env*')] == ['.env'], 'draft with credentials left behind')
    check(not list((base / 'shared/storage/app/private').glob('tables-*')), 'note not removed')
    check(not (base / 'current/public/install.php').exists(), 'browser installer left behind')
    check(int(sql(f'select count(*) from {prefix}_users')[0][0]) == 1, 'no administrator')
    foreign_untouched()
    again = terminal(['/bin/bash', str(base / 'bin/dartstats-deploy'), 'setup'], [])
    check('unverändert' in again and 'Fertig.' in again, again)
    return base


def from_package(home):
    shutil.copy(ROOT / 'dist/dartstats-deploy', home)
    shutil.copy(ROOT / f'dist/dartstats-{VERSION}.tar.gz', home)
    return home / 'dartstats-deploy'


def main():
    check(not tables(), 'the database is not empty')
    sql('create table users (id int primary key, name varchar(20))')
    sql("insert into users values (1, 'mine')")
    sql('create table migrations (id int primary key)')
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        update_and_restore(browser(work))
        base = ssh(work, 'home', from_package, 'one')
        ok('guided installation over SSH')
        # Killed before the link was removed: everything stays as it was.
        (base / '.switching').write_text(f'- {VERSION}\n')
        conf = base / 'deploy.conf'
        conf.write_text(conf.read_text().replace('=symlink', '=rename'))
        subprocess.run(['bash', base / 'bin/dartstats-deploy', 'rollback'], capture_output=True)
        check('SWITCH_MODE=symlink' in conf.read_text() and (base / 'current').is_symlink(), 'interrupted use-folder not undone')
        # Killed right after the link was removed: the next call completes the change.
        (base / '.switching').write_text(f'- {VERSION}\n')
        (base / 'current').unlink()
        subprocess.run(['bash', base / 'bin/dartstats-deploy', 'use-folder'], check=True, capture_output=True)
        check((base / 'current').is_dir() and not (base / 'current').is_symlink(), 'use-folder')
        subprocess.run([PHP, str(base / 'current/artisan'), 'dartstats:backup'], check=True, capture_output=True)
        ok('switch from link to folder')
        ssh(work, 'zip', lambda home: unpack(home) / 'bin/dartstats-deploy', 'two')
        ok('installation ZIP over SSH')
        home = work / 'again'
        home.mkdir()
        output = terminal(['/bin/bash', str(from_package(home)), 'setup'], [
            ('Adresse der App', 'https://localhost'), ('Datenbank-Server', f"{DB['HOST']}:{DB['PORT']}"), ('Datenbank-Name', DB['DATABASE']),
            ('Datenbank-Benutzer', DB['USERNAME']), ('Datenbank-Passwort', DB['PASSWORD']), ('Präfix', 'two'), ('nein', 'ja')])
        check('Fertig.' in output and 'Administrator anlegen' not in output, output)
        check(int(sql('select count(*) from two_users')[0][0]) == 1, 'existing account lost')
        ok('new installation on existing tables')
    print('All installer tests passed.')


main()

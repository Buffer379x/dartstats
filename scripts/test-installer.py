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
        [PHP, '-S', f'127.0.0.1:{PORT}', str(base / 'current/vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php')],
        cwd=public, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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

        shutil.copy(ROOT / 'deploy/install.php', public)
        status, body, _ = request('/install.php', {**form, 'reuse': '1'})
        check(status == 403 and '<form' not in body and not (public / 'install.php').exists(), 'installer usable twice')
        ok('installer is locked afterwards')
    finally:
        server.terminate()
        server.wait()
    return base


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
    backup = next((base / 'shared/storage/app/private/backups').glob('*pre-update*.zip')).name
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

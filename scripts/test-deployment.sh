#!/usr/bin/env bash
# Runs deploy/dartstats-deploy against a temporary webspace with a real package:
# first install, update, broken updates, rollback, both switch modes. Uses SQLite.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
php_bin="$(command -v php)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

fail() { echo "TEST FAILED: $*" >&2; exit 1; }
pass() { echo "ok - $*"; }

version_a=99.0.1; version_b=99.0.2; version_bad=99.0.3; version_floor=99.0.4
"$root/scripts/build-release.sh" "$version_a" >/dev/null
mkdir "$work/pkg"

# Variants of the same package: other version numbers, a failing migration, a rollback floor.
make_package() { # VERSION
  local version="$1" dir="$work/pkg/$1"
  mkdir "$dir"
  tar -xzf "$root/dist/dartstats-$version_a.tar.gz" -C "$dir"
  sed -i "s/\"version\": \"$version_a\"/\"version\": \"$version\"/" "$dir/release.json"
  if [ "$version" = "$version_bad" ]; then
    printf '<?php\nreturn new class extends Illuminate\\Database\\Migrations\\Migration {\n public function up(): void { throw new RuntimeException("broken on purpose"); }\n};\n' \
      > "$dir/database/migrations/2099_01_01_000000_broken.php"
  fi
  if [ "$version" = "$version_floor" ]; then echo "$version_floor" > "$dir/database/rollback-floor"; fi
  tar -C "$dir" -czf "$work/pkg/$version.tar.gz" .
}
for v in "$version_a" "$version_b" "$version_bad" "$version_floor"; do make_package "$v"; done
sha() { sha256sum "$work/pkg/$1.tar.gz" | cut -d' ' -f1; }

for mode in symlink rename; do
  echo "# switch mode $mode"
  base="$work/$mode"
  mkdir -p "$base/shared"
  printf 'PHP_BIN=%s\nSWITCH_MODE=%s\nKEEP_RELEASES=3\n' "$php_bin" "$mode" > "$base/deploy.conf"
  printf 'APP_ENV=production\nAPP_KEY=base64:%s\nAPP_URL=https://localhost\nDB_CONNECTION=sqlite\nDB_DATABASE=%s\nSESSION_DRIVER=database\nCACHE_STORE=database\nQUEUE_CONNECTION=sync\n' \
    "$("$php_bin" -r 'echo base64_encode(random_bytes(32));')" "$base/shared/db.sqlite" > "$base/shared/.env"
  : > "$base/shared/db.sqlite"
  DARTSTATS_BASE="$base" "$root/deploy/dartstats-deploy" setup > "$work/setup.log" || { cat "$work/setup.log"; fail "setup"; }
  tool="$base/bin/dartstats-deploy"
  send() { SSH_ORIGINAL_COMMAND="upload $1" "$tool" gate < "$work/pkg/$1.tar.gz" >/dev/null; }
  run() { SSH_ORIGINAL_COMMAND="$*" "$tool" gate > "$work/out.log" 2>&1; }
  active() { "$php_bin" -r 'echo json_decode(file_get_contents($argv[1]))->version;' "$base/current/release.json"; }
  health() {
    (cd "$base/current/public" && "$php_bin" -r '
      $_SERVER = ["REQUEST_URI" => "/api/v1/health", "REQUEST_METHOD" => "GET", "SCRIPT_NAME" => "/index.php", "SCRIPT_FILENAME" => getcwd()."/index.php", "HTTP_HOST" => "localhost", "HTTPS" => "on", "SERVER_PORT" => 443] + $_SERVER;
      require "index.php";')
  }

  send "$version_a"
  run install "$version_a" "$(printf '0%.0s' {1..64})" && fail "wrong checksum accepted"
  [ ! -e "$base/current" ] || fail "wrong checksum activated something"
  run install "$version_a" "$(sha "$version_a")" || { cat "$work/out.log"; fail "first install"; }
  [ "$(active)" = "$version_a" ] || fail "first install not active"
  grep -q "\"$version_a\"" <<< "$(health)" || fail "health after first install: $(health)"
  pass "first install"

  "$php_bin" "$base/current/artisan" dartstats:install --username=admin --name=Admin --password=only-for-this-test >/dev/null || fail "install command"

  send "$version_b"
  # A backup is being restored in the app: its data is incomplete, nothing may come in between.
  touch "$base/shared/storage/app/private/restore.json"
  run install "$version_b" "$(sha "$version_b")" && fail "update during a restore accepted"
  [ "$(active)" = "$version_a" ] || fail "update during a restore changed the version"
  rm "$base/shared/storage/app/private/restore.json"
  run install "$version_b" "$(sha "$version_b")" || { cat "$work/out.log"; fail "update"; }
  [ "$(active)" = "$version_b" ] || fail "update not active"
  ls "$base"/shared/storage/app/private/backups/*pre-update*.zip >/dev/null 2>&1 || fail "no backup before the update"
  users() { "$php_bin" -r 'echo (new PDO("sqlite:".$argv[1]))->query("select count(*) from users")->fetchColumn();' "$base/shared/db.sqlite"; }
  [ "$(users)" = 1 ] || fail "data lost in update"
  pass "update keeps data and creates a backup"

  send "$version_bad"
  run install "$version_bad" "$(sha "$version_bad")" && fail "broken update reported success"
  [ "$(active)" = "$version_b" ] || fail "broken update changed the active version"
  [ ! -e "$base/shared/storage/framework/down" ] || fail "maintenance mode left on"
  grep -q '"ok"' <<< "$(health)" || fail "old version unhealthy after broken update"
  [ ! -e "$base/releases/$version_bad" ] || fail "broken version still available for a rollback"
  pass "broken migration leaves the old version running"

  run rollback || { cat "$work/out.log"; fail "rollback"; }
  [ "$(active)" = "$version_a" ] && [ "$(users)" = 1 ] || fail "rollback"
  grep -q "\"$version_a\"" <<< "$(health)" || fail "health after rollback"
  pass "rollback"

  send "$version_b"
  run install "$version_b" "$(sha "$version_b")" || { cat "$work/out.log"; fail "repeated update"; }
  run rollback --discard || { cat "$work/out.log"; fail "rollback after a failed check"; }
  [ "$(active)" = "$version_a" ] && [ ! -e "$base/releases/$version_b" ] || fail "rejected version kept"
  pass "rollback after a failed check removes the rejected version"

  send "$version_floor"
  run install "$version_floor" "$(sha "$version_floor")" || { cat "$work/out.log"; fail "second update"; }
  run rollback "$version_a" && fail "rollback below the floor accepted"
  [ "$(active)" = "$version_floor" ] || fail "refused rollback changed the version"
  pass "rollback across an incompatible schema is refused"

  if [ "$mode" = rename ]; then
    # Killed between the two steps of the switch: nothing is active. The database already
    # belongs to the new version, so that one has to come back, not the old one.
    mv "$base/current" "$base/releases/$version_floor"
    echo "$version_b $version_floor" > "$base/.switching"
    run rollback "$version_a" && fail "rollback below the floor accepted after an interrupted switch"
    [ "$(active)" = "$version_floor" ] || fail "interrupted switch not repaired"
    grep -q '"ok"' <<< "$(health)" || fail "unhealthy after repairing the switch"
    pass "interrupted switch is repaired"
  fi

  run 'sh -c id' && fail "gate ran a foreign command"
  run 'install ../../x 00' && fail "gate accepted a path"
  pass "gate allows only deployment commands"
  [ "$(wc -l < "$base/shared/storage/app/private/deployments.jsonl")" = 7 ] || fail "deployment history"
done
echo "All deployment tests passed."

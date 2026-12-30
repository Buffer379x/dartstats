#!/usr/bin/env bash
# Builds dist/dartstats-VERSION.tar.gz from the committed state. Usage: scripts/build-release.sh 1.2.3
# Same commit and tool versions give the same archive.
set -euo pipefail
version="${1:?Version missing, e.g. 1.2.3}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || { echo "Not a semantic version: $version" >&2; exit 1; }
root="$(cd "$(dirname "$0")/.." && pwd)"
commit="$(git -C "$root" rev-parse HEAD)"
stamp="$(git -C "$root" log -1 --format=%ct HEAD)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

git -C "$root" archive HEAD | tar -x -C "$work"

(cd "$work/frontend" && npm ci --no-audit --no-fund && APP_VERSION="$version" npm run build)
(cd "$work/backend" && composer install --no-dev --no-interaction --no-progress --prefer-dist --optimize-autoloader)

pkg="$work/backend"
mkdir -p "$pkg/resources/spa" "$pkg/deploy"
mv "$work/frontend/dist/index.html" "$pkg/resources/spa/index.html"
cp -R "$work/frontend/dist/." "$pkg/public/"
cp "$work/deploy/dartstats-deploy" "$pkg/deploy/"
cp "$work/CHANGELOG.md" "$pkg/"
php -r '
  file_put_contents($argv[1], json_encode([
    "version" => $argv[2], "commit" => $argv[3], "builtAt" => gmdate("Y-m-d\TH:i:s\Z", (int) $argv[4]),
  ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");' "$pkg/release.json" "$version" "$commit" "$stamp"

mkdir -p "$root/dist"
archive="$root/dist/dartstats-$version.tar.gz"
tar --create --directory="$pkg" --sort=name --mtime="@$stamp" --owner=0 --group=0 --numeric-owner \
  --exclude=./.env --exclude=./.env.example --exclude=./storage --exclude=./tests --exclude=./database/seeders --exclude=./database/factories --exclude=./phpunit.xml \
  --exclude=./phpstan.neon --exclude=./.gitignore --exclude=./.gitattributes --exclude=./.editorconfig . \
  | gzip -9n > "$archive"
(cd "$root/dist" && sha256sum "dartstats-$version.tar.gz" > "dartstats-$version.tar.gz.sha256")
cp "$root/deploy/dartstats-deploy" "$root/dist/dartstats-deploy"
echo "Built $archive"

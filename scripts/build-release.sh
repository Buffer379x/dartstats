#!/usr/bin/env bash
# Builds from the committed state: dist/dartstats-VERSION.tar.gz for updates and
# dist/dartstats-install-VERSION.zip for the first installation in the browser. Usage: scripts/build-release.sh 1.2.3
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
cp "$work/deploy/dartstats-deploy" "$root/dist/dartstats-deploy"

# The ZIP holds the folder layout of the webspace, with the installer in the document root.
tree="$work/install/dartstats"
mkdir -p "$tree/current" "$tree/shared" "$tree/bin"
tar -xzf "$archive" -C "$tree/current"
cp "$work/deploy/install.php" "$tree/current/public/install.php"
cp "$work/deploy/dartstats-deploy" "$tree/bin/dartstats-deploy"
# Unpacked over an existing installation, this stops the old version before its files change.
mkdir -p "$tree/shared/storage/framework"
# If PHP never looks for changed files, the reset is what brings the new index.php into play.
printf '<?php\nfunction_exists("opcache_reset") && @opcache_reset();\nhttp_response_code(503);\nheader("Retry-After: 30");\nexit;\n' > "$tree/shared/storage/framework/maintenance.php"
installer="$root/dist/dartstats-install-$version.zip"
rm -f -- "$installer"
TZ=UTC php -r '
  [$_, $dir, $file, $stamp] = $argv;
  $names = [];
  foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::SELF_FIRST) as $entry) {
    $names[] = substr($entry->getPathname(), strlen($dir) + 1).($entry->isDir() ? "/" : "");
  }
  sort($names, SORT_STRING);
  // The first file stops an existing installation, the last one tells that all others are there.
  $first = ["dartstats/", "dartstats/shared/", "dartstats/shared/storage/", "dartstats/shared/storage/framework/", "dartstats/shared/storage/framework/maintenance.php"];
  $last = ["dartstats/current/public/install.php"];
  $names = [...$first, ...array_diff($names, $first, $last), ...$last];
  $zip = new ZipArchive;
  $zip->open($file, ZipArchive::CREATE | ZipArchive::EXCL) === true || exit(1);
  foreach ($names as $name) {
    $folder = str_ends_with($name, "/");
    ($folder ? $zip->addEmptyDir(rtrim($name, "/")) : $zip->addFile("$dir/$name", $name)) || exit(1);
    $zip->setMtimeName($name, (int) $stamp);
    $zip->setExternalAttributesName($name, ZipArchive::OPSYS_UNIX, (str_starts_with($name, "dartstats/shared/") ? ($folder ? 040700 : 0100600) : ($folder ? 040755 : 0100644)) << 16);
  }
  $zip->close() || exit(1);' "$work/install" "$installer" "$stamp"
(cd "$root/dist" && sha256sum "dartstats-install-$version.zip" > "dartstats-install-$version.zip.sha256")
echo "Built $archive"

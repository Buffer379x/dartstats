#!/usr/bin/env bash
# Development only: fresh demo database and API server on http://127.0.0.1:${PORT:-8000}.
# --keep starts the server without resetting the data.
set -euo pipefail
cd "$(dirname "$0")/../backend"
export APP_ENV=local APP_DEBUG=true APP_URL="${APP_URL:-http://localhost:5173}"
export DB_CONNECTION="${DB_CONNECTION:-sqlite}" DB_DATABASE="${DB_DATABASE:-$PWD/database/dev.sqlite}"
export SESSION_DRIVER=database CACHE_STORE=database QUEUE_CONNECTION=sync SESSION_SECURE_COOKIE=false
export APP_KEY="${APP_KEY:-base64:ZGFydHN0YXRzLWRldmVsb3BtZW50LW9ubHkta2V5ISE=}"
if [ "${1:-}" != --keep ]; then
  [ "$DB_CONNECTION" != sqlite ] || : > "$DB_DATABASE"
  php artisan migrate:fresh --force --quiet
  php artisan db:seed --class=DemoSeeder --force
fi
cd public
exec env PHP_CLI_SERVER_WORKERS=4 php -S "127.0.0.1:${PORT:-8000}" ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php

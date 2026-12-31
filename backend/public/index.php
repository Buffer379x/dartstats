<?php

use App\Services\ReleaseSwitch;
use Illuminate\Foundation\Application;
use Illuminate\Http\Request;

// Only the installation ZIP contains install.php. It deletes itself afterwards.
if (is_file(__DIR__.'/install.php') && ! is_file(__DIR__.'/../.env')) {
    header('Location: /install.php', true, 302);
    exit;
}

// Finishes an update. Has to come before anything that the update may have broken.
require_once __DIR__.'/../app/Services/ReleaseSwitch.php';
ReleaseSwitch::resume(dirname(__DIR__));

define('LARAVEL_START', microtime(true));

// Determine if the application is in maintenance mode...
if (file_exists($maintenance = __DIR__.'/../storage/framework/maintenance.php')) {
    require $maintenance;
}

// Register the Composer autoloader...
require __DIR__.'/../vendor/autoload.php';

// Bootstrap Laravel and handle the request...
/** @var Application $app */
$app = require_once __DIR__.'/../bootstrap/app.php';

$app->handleRequest(Request::capture());

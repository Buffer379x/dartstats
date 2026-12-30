<?php

use Illuminate\Support\Facades\Route;

Route::get('/{path?}', function () {
    abort_if(request()->is('api', 'api/*') || pathinfo(request()->path(), PATHINFO_EXTENSION) !== '', 404);
    $file = resource_path('spa/index.html');

    return response(is_file($file) ? file_get_contents($file) : 'DartStats frontend is missing.', 200, [
        'Content-Type' => is_file($file) ? 'text/html; charset=UTF-8' : 'text/plain; charset=UTF-8',
        'Cache-Control' => 'no-cache',
    ]);
})->where('path', '.*');

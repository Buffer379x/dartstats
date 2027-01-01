<?php

use App\Game\EngineException;
use App\Http\Access;
use App\Http\ApiError;
use App\Http\Controllers\SessionController;
use App\Http\FreshSession;
use App\Http\Headers;
use App\Http\Restoring;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull;
use Illuminate\Foundation\Http\Middleware\TrimStrings;
use Illuminate\Http\Middleware\HandleCors;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(commands: __DIR__.'/../routes/console.php', using: function () {
        Route::get('/api/v1/health', [SessionController::class, 'health']);
        Route::prefix('api/v1')->middleware(['web', 'auth.session', 'access:public'])->group(__DIR__.'/../routes/api.php');
        require __DIR__.'/../routes/web.php';
    })
    ->withMiddleware(function (Middleware $middleware) {
        $middleware->redirectGuestsTo('/');
        $middleware->prepend([Headers::class, Restoring::class]);
        $middleware->appendToGroup('web', FreshSession::class);
        $middleware->alias(['access' => Access::class]);
        $middleware->remove([ConvertEmptyStringsToNull::class, TrimStrings::class, HandleCors::class]);
    })
    ->withExceptions(function (Exceptions $exceptions) {
        $exceptions->dontReport([ApiError::class, EngineException::class]);
        $exceptions->render(fn (Throwable $e, Request $r) => $r->is('api', 'api/*') ? Headers::apply($r, ApiError::renderError($e)) : null);
    })->create();

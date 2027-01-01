<?php

use App\Http\Controllers;
use Illuminate\Support\Facades\Route;

Route::get('session', [Controllers\SessionController::class, 'session']);
Route::post('login', [Controllers\SessionController::class, 'login'])->middleware('throttle:login');
Route::post('links/inspect', [Controllers\LinkController::class, 'inspect'])->middleware('throttle:20,1,inspect');
Route::post('register', [Controllers\LinkController::class, 'register'])->middleware('throttle:10,1,register');
Route::post('password-reset', [Controllers\LinkController::class, 'reset'])->middleware('throttle:10,1,reset');
Route::post('boards/view', [Controllers\BoardController::class, 'view']);
Route::middleware('access')->group(function () {
    Route::post('logout', [Controllers\SessionController::class, 'logout']);
    Route::patch('me', [Controllers\SessionController::class, 'update']);
    Route::put('me/password', [Controllers\SessionController::class, 'password'])->middleware('throttle:10,1,password');
    Route::post('me/confirm-password', [Controllers\SessionController::class, 'confirm'])->middleware('throttle:5,1,confirm');
    Route::get('me/export', [Controllers\ExportController::class, 'download']);
    Route::get('me/ghosts', [Controllers\PlayerController::class, 'ghosts']);
    Route::get('invitations', [Controllers\LinkController::class, 'index']);
    Route::post('invitations', [Controllers\LinkController::class, 'store']);
    Route::delete('invitations/{id}', [Controllers\LinkController::class, 'destroy'])->whereNumber('id');
    Route::get('players', [Controllers\PlayerController::class, 'index']);
    Route::post('players', [Controllers\PlayerController::class, 'store']);
    Route::patch('players/{id}', [Controllers\PlayerController::class, 'update'])->whereUuid('id');
    Route::get('rankings', [Controllers\PlayerController::class, 'rankings']);
    Route::get('players/{id}/stats', [Controllers\PlayerController::class, 'stats'])->whereUuid('id');
    Route::post('players/{id}/merge', [Controllers\PlayerController::class, 'merge'])->whereUuid('id');
    Route::post('players/{id}/reset', [Controllers\PlayerController::class, 'reset'])->whereUuid('id');
    Route::get('claims', [Controllers\PlayerController::class, 'claims']);
    Route::post('players/{id}/claims', [Controllers\PlayerController::class, 'claim'])->whereUuid('id');
    Route::post('claims/{id}/approve', [Controllers\PlayerController::class, 'approve'])->whereNumber('id');
    Route::post('claims/{id}/reject', [Controllers\PlayerController::class, 'reject'])->whereNumber('id');
    Route::get('matches', [Controllers\MatchController::class, 'index']);
    Route::post('matches', [Controllers\MatchController::class, 'store']);
    Route::post('matches/known', [Controllers\MatchController::class, 'known']);
    Route::get('matches/{id}', [Controllers\MatchController::class, 'show'])->whereUuid('id');
    Route::get('matches/{id}/changes', [Controllers\MatchController::class, 'changes'])->whereUuid('id');
    Route::post('matches/{id}/events', [Controllers\MatchController::class, 'append'])->whereUuid('id');
    Route::post('matches/{id}/claim', [Controllers\MatchController::class, 'claim'])->whereUuid('id');
    Route::post('matches/{id}/abort', [Controllers\MatchController::class, 'abort'])->whereUuid('id');
    Route::delete('matches/{id}', [Controllers\MatchController::class, 'destroy'])->whereUuid('id');
    Route::put('matches/{id}/scorekeepers', [Controllers\MatchController::class, 'scorekeepers'])->whereUuid('id');
    Route::put('matches/{id}/participation', [Controllers\MatchController::class, 'participation'])->whereUuid('id');
    Route::get('me/board', [Controllers\BoardController::class, 'show']);
    Route::post('me/board', [Controllers\BoardController::class, 'store']);
    Route::delete('me/board', [Controllers\BoardController::class, 'destroy']);
    Route::post('lobbies', [Controllers\LobbyController::class, 'store'])->middleware('throttle:30,1,lobby-open');
    Route::middleware('throttle:120,1,lobby')->group(function () {
        Route::get('lobbies/{code}', [Controllers\LobbyController::class, 'show']);
        Route::post('lobbies/{code}/join', [Controllers\LobbyController::class, 'join']);
        Route::post('lobbies/{code}/leave', [Controllers\LobbyController::class, 'leave']);
    });
});
Route::prefix('admin')->middleware('access:admin')->group(function () {
    Route::get('users', [Controllers\AdminController::class, 'users']);
    Route::patch('users/{id}', [Controllers\AdminController::class, 'update'])->whereNumber('id');
    Route::post('users/{id}/reset-link', [Controllers\LinkController::class, 'resetLink'])->whereNumber('id');
    Route::delete('users/{id}', [Controllers\AdminController::class, 'destroy'])->whereNumber('id');
    Route::get('settings', [Controllers\AdminController::class, 'settings']);
    Route::put('settings', [Controllers\AdminController::class, 'save']);
    Route::get('updates', [Controllers\AdminController::class, 'updates']);
    Route::post('updates/check', [Controllers\AdminController::class, 'check']);
    Route::post('updates/install', [Controllers\AdminController::class, 'install'])->middleware('throttle:10,1,update');
    Route::post('reset', [Controllers\AdminController::class, 'reset'])->middleware('throttle:5,1,data-reset');
    Route::get('backups', [Controllers\BackupController::class, 'index']);
    Route::post('backups', [Controllers\BackupController::class, 'store']);
    Route::get('backups/{name}/download', [Controllers\BackupController::class, 'download']);
    Route::delete('backups/{name}', [Controllers\BackupController::class, 'destroy']);
});

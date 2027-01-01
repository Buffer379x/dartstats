<?php

namespace App\Http;

use App\Services\Restore;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** While a backup is being restored nobody gets in. Every visit does a part of the work instead. */
final class Restoring
{
    public function handle(Request $request, \Closure $next): Response
    {
        if (! Restore::pending()) {
            return $next($request);
        }
        app(Restore::class)->proceed();

        return ($request->is('api/*')
            ? response()->json(['code' => 'maintenance', 'message' => 'maintenance'], 503)
            : response('<!doctype html><title>DartStats</title><p>DartStats …</p>', 503)->header('Refresh', '3'))
            ->header('Retry-After', '1');
    }
}

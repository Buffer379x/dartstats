<?php

namespace App\Http;

use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Never stores a session under an id that the server does not know (any more). A slow request writes
 * its session at the end. If somebody signed out in the meantime, that hits nothing, unless another
 * request has brought the old id back to life: then the account would be signed in again.
 */
final class FreshSession
{
    public function handle(Request $request, \Closure $next): Response
    {
        $session = $request->session();
        if (! $session->has('known')) {
            // A new session holds nothing but its token.
            if (array_keys($session->all()) === ['_token']) {
                $session->migrate();
            }
            $session->put('known', true);
        }

        return $next($request);
    }
}

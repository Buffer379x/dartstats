<?php

namespace App\Http;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

final class Access
{
    public function handle(Request $request, \Closure $next, string $level = 'member'): Response
    {
        $user = $request->user();
        if ($user && ! $user->is_active) {
            Auth::logout();
            $request->session()->invalidate();
            throw new ApiError('account_disabled', 403);
        }
        if ($level !== 'public' && ! $user) {
            throw new ApiError('unauthenticated', 401);
        }
        if ($level === 'admin' && $user->role !== 'admin') {
            abort(403);
        }

        return $next($request);
    }

    public static function confirmed(): void
    {
        ApiError::ensure(session('confirmed.user') === auth()
            ->id()
                && session('confirmed.time', 0) > now()->timestamp - 600, 'password_confirmation_required', 403);
    }
}

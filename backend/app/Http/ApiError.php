<?php

namespace App\Http;

use App\Game\EngineException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class ApiError extends \RuntimeException
{
    /**
     * @param  array<mixed>  $extra
     */
    public function __construct(string $code = 'validation_failed', int $status = 422, public array $extra = [])
    {
        parent::__construct($code, $status);
    }

    public static function ensure(bool $valid, string $code = 'validation_failed', int $status = 422): void
    {
        if (! $valid) {
            throw new self($code, $status);
        }
    }

    public static function renderError(Throwable $e): JsonResponse
    {
        $extra = [];
        if ($e instanceof self) {
            $status = $e->getCode();
            $code = $e->getMessage();
            $extra = $e->extra;
        } elseif ($e instanceof ValidationException) {
            $status = 422;
            $code = 'validation_failed';
            foreach ($e->validator->failed() as $key => $errors) {
                $extra['errors'][$key] = array_map('strtolower', array_keys($errors));
            }
        } elseif ($e instanceof EngineException) {
            $status = 422;
            $code = $e->getMessage();
        } else {
            $status = match (true) {
                $e instanceof AuthenticationException => 401,
                $e instanceof UniqueConstraintViolationException => 409,
                $e instanceof HttpExceptionInterface => $e->getStatusCode(),
                default => 500
            };
            if ($status === 405) {
                $status = 404;
            }
            $code = match ($status) {
                401 => 'unauthenticated',
                403 => 'forbidden',
                404 => 'not_found',
                409 => 'id_conflict',
                419 => 'csrf_mismatch',
                429 => 'too_many_requests',
                503 => 'maintenance',
                default => 'server_error'
            };
        }

        return response()->json(['code' => $code, 'message' => $code] + $extra, $status);
    }
}

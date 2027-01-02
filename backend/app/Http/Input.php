<?php

namespace App\Http;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Validator;

final class Input
{
    const USERNAME = 'required|string|regex:/^[A-Za-z0-9._-]{1,64}$/D';

    const PASSWORD = ['required', 'string', 'min:10', 'regex:/^.{1,72}$/sD', 'not_regex:/\\x00/'];

    const NAME = 'required|string|max:100';

    const UUID = 'required|string|uuid|lowercase';

    /**
     * @param  array<mixed>  $rules
     * @param  array<mixed>  $data
     * @return array<mixed>
     */
    public static function read(array $rules, ?array $data = null): array
    {
        if ($data === null) {
            if (request()->isMethod('GET')) {
                $data = request()->query();
            } else {
                $body = request()->getContent();
                ApiError::ensure($body === '' || (request()->isJson() && json_validate($body, 32)));
                $data = request()->json()->all();
            }
        }
        foreach ($data as $field => $value) {
            ApiError::ensure(isset($rules[$field]) && ! str_contains((string) $field, '.'));
        }
        // Laravel skips non-implicit rules for blank strings, including boolean:strict.
        array_walk_recursive($data, static function ($value): void {
            ApiError::ensure(! is_string($value) || trim($value) !== '');
        });
        self::finite($data);

        return Validator::make($data, $rules)->validate();
    }

    /**
     * 1e309 is valid JSON, but no number here.
     *
     * @param  array<mixed>  $data
     */
    public static function finite(array $data): void
    {
        array_walk_recursive($data, static fn ($value) => ApiError::ensure(! is_float($value) || is_finite($value)));
    }

    public static function date(mixed $value, bool $client = true): string
    {
        ApiError::ensure(is_string($value) && preg_match('/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/D', $value) === 1);
        try {
            $d = CarbonImmutable::parse($value)->utc();
        } catch (\Exception) {
            throw new ApiError;
        }
        ApiError::ensure(empty($d::getLastErrors()['warning_count']) && $d->year >= 1000 && $d->year <= 9999);
        // A device clock running fast must not make an offline match impossible to upload.
        if ($client && $d->isFuture()) {
            $d = now()->toImmutable();
        }

        return $d->format('Y-m-d H:i:s.u');
    }

    public static function iso(?string $date): ?string
    {
        return $date === null ? null : CarbonImmutable::parse($date)->utc()->toISOString();
    }

    public static function now(): string
    {
        return now()->format('Y-m-d H:i:s.u');
    }

    public static function canonical(mixed $value): string
    {
        return json_encode(self::sorted($value), JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
    }

    private static function sorted(mixed $value): mixed
    {
        if (is_array($value)) {
            if (! array_is_list($value)) {
                ksort($value);
            }
            $value = array_map(self::sorted(...), $value);
        }

        return $value;
    }
}

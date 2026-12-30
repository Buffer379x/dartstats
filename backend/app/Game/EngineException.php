<?php

namespace App\Game;

final class EngineException extends \DomainException
{
    public static function check(bool $ok, string $code = 'invalid_visit'): void
    {
        if (! $ok) {
            throw new self($code);
        }
    }
}

<?php

namespace App\Game;

final readonly class Darts
{
    private function __construct(public string $code, public int $segment, public int $multiplier, public int $value) {}

    /** @return array<string,self> */
    public static function all(): array
    {
        static $table = null;
        if ($table === null) {
            $table = ['M' => new self('M', 0, 0, 0)];
            foreach ([1 => 'S', 2 => 'D', 3 => 'T'] as $m => $prefix) {
                foreach (range(1, 20) as $n) {
                    $table[$prefix.$n] = new self($prefix.$n, $n, $m, $n * $m);
                }
                if ($m < 3) {
                    $table[$prefix.'B'] = new self($prefix.'B', 25, $m, 25 * $m);
                }
            }
        }

        return $table;
    }

    public static function parseDart(mixed $code): self
    {
        EngineException::check(is_string($code) && isset(self::all()[$code]), 'invalid_dart');

        return self::all()[$code];
    }

    public function satisfies(string $rule): bool
    {
        return match ($rule) {
            'straight' => $this->multiplier > 0,
            'double' => $this->multiplier === 2,
            'master' => $this->multiplier >= 2,
            default => throw new EngineException('invalid_config')
        };
    }
}

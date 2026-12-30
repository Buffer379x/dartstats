<?php

namespace App\Game;

interface GameMode
{
    /**
     * @param  array<mixed>  $config
     */
    public function validate(array $config): void;

    /**
     * @param  array<mixed>  $config
     * @return array<mixed>
     */
    public function initial(array $config): array;

    /**
     * @param  array<mixed>  $sides
     * @param  array<mixed>  $visit
     * @param  array<mixed>  $config
     * @return array<mixed>
     */
    public function apply(array &$sides, int $index, array $visit, array $config): array;
}

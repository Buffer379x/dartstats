<?php

namespace App\Game;

interface GameMode
{
    /**
     * @param  array<mixed>  $config
     */
    public function validate(array $config, int $sides): void;

    /**
     * For one side and one leg only.
     *
     * @param  array<mixed>  $config
     */
    public function solo(array $config): bool;

    /**
     * A side finishes on its own, so that the others can play on for places.
     */
    public function places(): bool;

    /**
     * Eliminated sides are skipped until the leg ends.
     *
     * @param  array<mixed>  $side
     */
    public function out(array $side): bool;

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

import { CLOCK_TARGETS, clockTarget } from './clock'
import { isHit, roundTargets } from './rounds'
import type { DartCode, GameConfig, MatchState, Target } from './types'

/** Modes in which a miss means "not the target" and says nothing about where the dart went. */
export function hasTargets(config: GameConfig): boolean {
  return !['x01', 'cricket', 'highscore', 'checkout'].includes(config.mode)
}

/** What the next dart of the thrower is aimed at. null where nothing is prescribed. */
export function nextTarget(config: GameConfig, state: MatchState, darts: readonly DartCode[]): Target | null {
  const side = state.throwerSide
  if (side === null) return null
  switch (config.mode) {
    case 'x01':
    case 'cricket':
    case 'checkout':
    case 'killer':
      return null
    case 'clock': {
      let hits = state.sides[side].points
      for (const code of darts) if (hits < CLOCK_TARGETS && isHit(clockTarget(config, hits), code)) hits++
      return hits < CLOCK_TARGETS ? clockTarget(config, hits) : null
    }
    default: {
      const thrown = state.visits.filter((v) => v.side === side && v.set === state.set && v.leg === state.leg).length
      return roundTargets(config, thrown + 1)?.[Math.min(darts.length, 2)] ?? null
    }
  }
}

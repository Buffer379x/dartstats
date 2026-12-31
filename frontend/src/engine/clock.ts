import type { GameMode } from './mode'
import { isHit } from './rounds'
import { EngineError, type ClockConfig, type Target } from './types'

/** 1 to 20, then bull. */
export const CLOCK_TARGETS = 21

const prefix = { any: 'S', double: 'D', triple: 'T' } as const

/** The target after so many hits. */
export function clockTarget(config: ClockConfig, hits: number): Target {
  if (hits < 20) return `${prefix[config.hit]}${hits + 1}`
  return config.hit === 'double' ? 'DB' : 'SB'
}

export const clock: GameMode<ClockConfig, { points: number }> = {
  places: true,
  validate(config) {
    if (typeof config.hit !== 'string' || !Object.hasOwn(prefix, config.hit)) throw new EngineError('invalid_config')
  },
  initial: () => ({ points: 0 }),
  apply(sides, index, visit, config) {
    if (visit.kind !== 'darts') throw new EngineError('invalid_visit')
    const before = sides[index].points
    let after = before
    for (const code of visit.darts) {
      if (after === CLOCK_TARGETS) throw new EngineError('darts_after_end')
      if (isHit(clockTarget(config, after), code)) after++
    }
    const done = after === CLOCK_TARGETS
    if (!done && visit.darts.length < 3) throw new EngineError('incomplete_visit')
    return {
      own: { points: after },
      sides: null,
      winner: done ? 'self' : null,
      result: {
        score: after - before,
        marks: after - before,
        dartsThrown: visit.darts.length,
        before,
        after,
        bust: false,
        checkout: null,
        doubleAttempts: null,
      },
    }
  },
  view: (state) => ({ points: state.points, opened: true, marks: null }),
}

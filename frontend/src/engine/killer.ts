import { parseDart } from './darts'
import type { GameMode } from './mode'
import { EngineError, type KillerConfig } from './types'

interface KillerSideState {
  lives: number
  killer: boolean
}

export const killer: GameMode<KillerConfig, KillerSideState> = {
  validate({ lives, numbers }, sideCount) {
    const valid =
      Number.isInteger(lives) && lives >= 1 && lives <= 9 &&
      Array.isArray(numbers) && numbers.length === sideCount && new Set(numbers).size === sideCount &&
      numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 20)
    if (!valid) throw new EngineError('invalid_config')
    if (sideCount < 2) throw new EngineError('invalid_sides')
  },
  initial: (config) => ({ lives: config.lives, killer: false }),
  apply(current, index, visit, config) {
    if (visit.kind !== 'darts') throw new EngineError('invalid_visit')
    const sides = current.map((s) => ({ ...s }))
    const own = sides[index]
    const before = own.lives
    let marks = 0
    let score = 0
    let winner: number | null = null

    for (const code of visit.darts) {
      if (winner !== null || own.lives === 0) throw new EngineError('darts_after_end')
      const dart = parseDart(code)
      const hit = dart.multiplier === 2 ? config.numbers.indexOf(dart.segment) : -1
      if (hit < 0 || sides[hit].lives === 0 || (hit !== index && !own.killer)) continue
      marks++
      if (hit === index && !own.killer) own.killer = true
      else {
        sides[hit].lives--
        if (hit !== index) score++
      }
      const alive = sides.flatMap((s, i) => (s.lives > 0 ? [i] : []))
      if (alive.length === 1) winner = alive[0]
    }
    if (winner === null && own.lives > 0 && visit.darts.length < 3) throw new EngineError('incomplete_visit')

    return {
      sides,
      winner,
      result: {
        score,
        marks,
        dartsThrown: visit.darts.length,
        before,
        after: own.lives,
        bust: false,
        checkout: null,
        doubleAttempts: null,
      },
    }
  },
  out: (state) => state.lives === 0,
  view: (state) => ({ points: state.lives, opened: state.killer, marks: null }),
}

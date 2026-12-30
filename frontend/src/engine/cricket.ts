import { parseDart } from './darts'
import type { GameMode } from './mode'
import { EngineError, type CricketConfig } from './types'

export const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25] as const

interface CricketSideState {
  points: number
  marks: Record<string, number>
}

const variants = ['standard', 'cutthroat', 'noscore']

const allClosed = (side: CricketSideState) => CRICKET_TARGETS.every((t) => side.marks[t] === 3)

function hasWon(sides: CricketSideState[], index: number, config: CricketConfig): boolean {
  const side = sides[index]
  if (!allClosed(side)) return false
  if (config.variant === 'noscore') return true
  return sides.every((other, i) =>
    i === index || (config.variant === 'cutthroat' ? side.points <= other.points : side.points >= other.points),
  )
}

export const cricket: GameMode<CricketConfig, CricketSideState> = {
  validate(config) {
    if (!variants.includes(config.variant)) throw new EngineError('invalid_config')
  },
  initial: () => ({ points: 0, marks: Object.fromEntries(CRICKET_TARGETS.map((t) => [t, 0])) }),
  apply(current, index, visit, config) {
    if (visit.kind !== 'darts') throw new EngineError('invalid_visit')
    const sides = current.map((s) => ({ points: s.points, marks: { ...s.marks } }))
    const before = sides[index].points
    let marks = 0
    let score = 0
    let winner: number | null = null

    for (const code of visit.darts) {
      if (winner !== null) throw new EngineError('darts_after_end')
      const dart = parseDart(code)
      const own = sides[index].marks[dart.segment]
      if (own === undefined) continue
      const closing = Math.min(3 - own, dart.multiplier)
      sides[index].marks[dart.segment] = own + closing
      marks += closing
      const extra = dart.multiplier - closing
      const open = sides.filter((s, i) => i !== index && s.marks[dart.segment] < 3)
      if (extra > 0 && open.length > 0 && config.variant !== 'noscore') {
        const points = extra * dart.segment
        marks += extra
        if (config.variant === 'cutthroat') {
          for (const side of open) side.points += points
          score += points * open.length
        } else {
          sides[index].points += points
          score += points
        }
      }
      if (hasWon(sides, index, config)) winner = index
      else {
        const other = sides.findIndex((_, i) => hasWon(sides, i, config))
        if (other >= 0) winner = other
      }
    }
    if (winner === null && visit.darts.length < 3) throw new EngineError('incomplete_visit')

    return {
      sides,
      winner,
      result: {
        score,
        marks,
        dartsThrown: visit.darts.length,
        before,
        after: sides[index].points,
        bust: false,
        checkout: null,
        doubleAttempts: null,
      },
    }
  },
  view: (state) => ({ points: state.points, opened: true, marks: state.marks }),
}

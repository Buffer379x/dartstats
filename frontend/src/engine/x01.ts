import { parseDart, satisfies } from './darts'
import { attemptsPossible, isDeadScore, isOneDartFinish, minDartsToFinish, possibleTotals } from './finish'
import type { GameMode, VisitOutcome } from './mode'
import { EngineError, type DartCode, type DartsVisitInput, type TotalVisitInput, type X01Config } from './types'

interface X01SideState {
  points: number
  opened: boolean
}

function isCount(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function applyTotal(state: X01SideState, visit: TotalVisitInput, config: X01Config): VisitOutcome<X01SideState> {
  const before = state.points
  const dartsUsed = visit.dartsUsed ?? null
  const attempts = visit.doubleAttempts ?? null
  if (dartsUsed !== null && !isCount(dartsUsed, 1, 3)) throw new EngineError('invalid_visit')
  if (attempts !== null && !isCount(attempts, 0, 3)) throw new EngineError('invalid_visit')

  let bust = visit.bust === true
  if (visit.total === null) {
    if (!bust) throw new EngineError('invalid_visit')
  } else {
    if (!isCount(visit.total, 0, 180) || !possibleTotals(state.opened, config.in).has(visit.total)) {
      throw new EngineError('impossible_total')
    }
    bust = bust || isDeadScore(before - visit.total, config.out)
  }

  const total = bust ? 0 : (visit.total as number)
  const after = before - total
  const finish = !bust && after === 0
  let dartsThrown = dartsUsed ?? 3
  if (finish) {
    const min = minDartsToFinish(before, config.out, state.opened, config.in)
    if (min === null) throw new EngineError('impossible_checkout')
    if (dartsUsed === null && min < 3) throw new EngineError('darts_used_required')
    dartsThrown = dartsUsed ?? 3
    if (dartsThrown < min) throw new EngineError('impossible_checkout')
  } else if (!bust && dartsThrown !== 3) {
    throw new EngineError('incomplete_visit')
  }

  let doubleAttempts = attempts
  if (!attemptsPossible(before, after, bust, config.out, state.opened, config.in, dartsThrown)) {
    if (attempts !== null && attempts > 0) throw new EngineError('invalid_visit')
    doubleAttempts = 0
  } else if (attempts !== null && (attempts > dartsThrown || (finish && attempts < 1))) {
    throw new EngineError('invalid_visit')
  }

  return {
    sides: null,
    own: { points: after, opened: state.opened || total > 0 },
    winner: finish ? 'self' : null,
    result: {
      score: total,
      marks: null,
      dartsThrown,
      before,
      after,
      bust,
      checkout: finish ? before : null,
      doubleAttempts,
    },
  }
}

interface DartDetail {
  code: DartCode
  /** Points left before this dart. */
  before: number
  after: number
  opened: boolean
  /** Thrown at a finishing segment. */
  attempt: boolean
  /** Finished the leg. */
  hit: boolean
  bust: boolean
}

/** What every single dart of a visit did. */
export function dartDetails(points: number, opened: boolean, codes: readonly DartCode[], config: X01Config): DartDetail[] {
  const details: DartDetail[] = []
  for (const [index, code] of codes.entries()) {
    const last = details.at(-1)
    if (last && (last.bust || last.hit)) throw new EngineError('darts_after_end')
    const dart = parseDart(code)
    const before = points
    // With 50 left most players set up a double instead of going for the bull,
    // so it only counts as an attempt on the last dart or when the bull area is hit.
    const setsUp = before === 50 && config.out !== 'straight' && index < 2 && dart.segment !== 25
    const aimed = opened && !setsUp && isOneDartFinish(before, config.out)
    opened = opened || satisfies(dart, config.in)
    if (opened) points -= dart.value
    const bust = points === 0 ? !satisfies(dart, config.out) : isDeadScore(points, config.out)
    const hit = points === 0 && !bust
    details.push({ code, before, after: points, opened, attempt: aimed || hit, hit, bust })
  }
  return details
}

function applyDarts(state: X01SideState, visit: DartsVisitInput, config: X01Config): VisitOutcome<X01SideState> {
  const before = state.points
  const details = dartDetails(before, state.opened, visit.darts, config)
  const last = details.at(-1)
  const bust = last?.bust ?? false
  const finish = last?.hit ?? false
  if (!bust && !finish && visit.darts.length < 3) throw new EngineError('incomplete_visit')

  const after = bust || !last ? before : last.after
  return {
    sides: null,
    own: { points: after, opened: bust || !last ? state.opened : last.opened },
    winner: finish ? 'self' : null,
    result: {
      score: before - after,
      marks: null,
      dartsThrown: visit.darts.length,
      before,
      after,
      bust,
      checkout: finish ? before : null,
      doubleAttempts: details.filter((d) => d.attempt).length,
    },
  }
}

const rules = ['straight', 'double', 'master']

export const x01: GameMode<X01Config, X01SideState> = {
  places: true,
  validate(config) {
    if (!isCount(config.start, 2, 9999) || !rules.includes(config.in) || !rules.includes(config.out)) {
      throw new EngineError('invalid_config')
    }
  },
  initial: (config) => ({ points: config.start, opened: config.in === 'straight' }),
  apply(sides, index, visit, config) {
    return visit.kind === 'total'
      ? applyTotal(sides[index], visit, config)
      : applyDarts(sides[index], visit, config)
  },
  view: (state) => ({ points: state.points, opened: state.opened, marks: null }),
}

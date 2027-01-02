import {
  attemptsPossible,
  isDeadScore,
  minDartsToFinish,
  parseDart,
  possibleTotals,
  regularRounds,
  replay,
  roundTargets,
  nextTarget,
  satisfies,
  type DartCode,
  type GameConfig,
  type MatchEvent,
  type MatchState,
  type SideState,
  type Target,
  type VisitInput,
  type X01Config,
} from '../../engine'
import type { MatchMeta } from '../../api/types'
import { engineSides } from '../../match/localMatch'

export interface QuickVisitPrompt {
  /** Whether the visit is a valid checkout (remaining reaches 0). */
  isFinish: boolean
  /** Whether the visit is a bust. */
  isBust: boolean
  /** Minimum darts needed to finish (1..3) when isFinish is true. */
  minDarts: number | null
  /** True when the sheet must ask how many darts were used. */
  askDarts: boolean
  /** True when the sheet should ask for double attempts (with "not recorded" option). */
  askAttempts: boolean
  /** True if the sheet should open at all. */
  needsSheet: boolean
}

export interface QuickPreview {
  valid: boolean
  isBust: boolean
  isFinish: boolean
  after: number
  reason: 'impossible_total' | 'impossible_checkout' | null
}

/** Evaluates a quick-scoring total input against the current X01 side state. */
export function evaluateQuickTotal(
  before: number,
  opened: boolean,
  total: number,
  config: X01Config,
): QuickPreview {
  if (!Number.isInteger(total) || total < 0 || total > 180 || !possibleTotals(opened, config.in).has(total)) {
    return { valid: false, isBust: false, isFinish: false, after: before, reason: 'impossible_total' }
  }
  const after = before - total
  if (isDeadScore(after, config.out)) {
    return { valid: true, isBust: true, isFinish: false, after: before, reason: null }
  }
  if (after === 0) {
    const min = minDartsToFinish(before, config.out, opened, config.in)
    if (min === null) {
      return { valid: false, isBust: false, isFinish: false, after: before, reason: 'impossible_checkout' }
    }
    return { valid: true, isBust: false, isFinish: true, after: 0, reason: null }
  }
  return { valid: true, isBust: false, isFinish: false, after, reason: null }
}

/** Determines whether the darts/double-attempts sheet must be shown for a quick visit. */
export function getQuickVisitPrompt(
  before: number,
  opened: boolean,
  total: number | null,
  bust: boolean,
  config: X01Config,
): QuickVisitPrompt {
  const after = bust || total === null ? before : before - total
  const isFinish = !bust && after === 0
  const minDarts = isFinish ? minDartsToFinish(before, config.out, opened, config.in) : null
  const askDarts = isFinish && minDarts !== null && minDarts < 3
  const askAttempts = attemptsPossible(before, after, bust, config.out, opened, config.in)
  return {
    isFinish,
    isBust: bust,
    minDarts,
    askDarts,
    askAttempts,
    needsSheet: askDarts || askAttempts,
  }
}

export interface DartsPreview {
  points: number
  opened: boolean
  bust: boolean
  finish: boolean
  scored: number
  complete: boolean
}

/** Simulates 0..3 darts in X01 to preview remaining score and detect bust/finish auto-commit. */
export function previewX01Darts(
  before: number,
  initialOpened: boolean,
  darts: readonly DartCode[],
  config: X01Config,
): DartsPreview {
  let points = before
  let opened = initialOpened
  let bust = false
  let finish = false

  for (const code of darts) {
    if (bust || finish) break
    const dart = parseDart(code)
    if (!opened && satisfies(dart, config.in)) opened = true
    if (!opened) continue
    points -= dart.value
    if (points === 0) {
      if (satisfies(dart, config.out)) finish = true
      else bust = true
    } else if (isDeadScore(points, config.out)) {
      bust = true
    }
  }

  const after = bust ? before : points
  return {
    points: after,
    opened: bust ? initialOpened : opened,
    bust,
    finish,
    scored: before - after,
    complete: bust || finish || darts.length >= 3,
  }
}

/** The dart typed as a ring and a number, or null where the board has no such field. */
export function dartFromKeys(ring: 'S' | 'D' | 'T', n: number): DartCode | null {
  if (n === 0) return 'M'
  if (n === 25) return ring === 'T' ? null : `${ring}B`
  if (n === 50) return ring === 'S' ? 'DB' : null
  return n <= 20 ? `${ring}${n}` : null
}

export const BIG_TREBLES: readonly DartCode[] = ['T20', 'T19', 'T18']

/**
 * The three keys above the ring: the big trebles, or the fields of the way out. A field that stays
 * keeps its place from before. New ones come in from the right, so the closing double is where the
 * hand already is.
 */
export function shortcutKeys(route: readonly DartCode[], before: readonly DartCode[] = BIG_TREBLES): DartCode[] {
  const keys: (DartCode | null)[] = before.map((code) => (route.includes(code) || BIG_TREBLES.includes(code) ? code : null))
  const added = [...new Set(route)].filter((code) => !keys.includes(code)).reverse()
  for (const code of added) {
    const free = keys.lastIndexOf(null)
    keys[free >= 0 ? free : keys.findLastIndex((key) => key !== null && !route.includes(key))] = code
  }
  const spare = BIG_TREBLES.filter((code) => !keys.includes(code))
  return keys.map((code) => code ?? (spare.shift() as DartCode))
}

/** More than can be scored in a visit, so that nothing ends and nothing busts. */
const ENDLESS = 9999

/** Everything a visit is entered with where any field may count. */
export interface Scoring {
  rules: X01Config
  before: number
  opened: boolean
  /** High Score: points so far. There is nothing to count down then. */
  collected?: number
}

/** X01, checkout training and High Score share their keys: they all score with every field of the board. */
export function scoringOf(config: GameConfig, side: SideState): Scoring | null {
  if (config.mode === 'x01') return { rules: config, before: side.points, opened: side.opened }
  if (config.mode === 'checkout' && side.task) {
    const { target, rest } = side.task
    return { rules: { mode: 'x01', start: target, in: 'straight', out: config.out, format: config.format }, before: rest, opened: true }
  }
  if (config.mode === 'highscore') {
    return {
      rules: { mode: 'x01', start: ENDLESS, in: 'straight', out: 'straight', format: config.format },
      before: ENDLESS,
      opened: true,
      collected: side.points,
    }
  }
  return null
}

const withVisit = (meta: MatchMeta, events: MatchEvent[], participant: string, darts: DartCode[]) =>
  replay(meta.config, engineSides(meta), [
    ...events,
    { id: 'preview', type: 'visit', payload: { participant, kind: 'darts', darts } },
  ])

/** With three darts a visit is over, with fewer only where the leg is. */
export function isComplete(meta: MatchMeta, events: MatchEvent[], participant: string, darts: DartCode[]): boolean {
  if (darts.length >= 3) return true
  try {
    withVisit(meta, events, participant, darts)
    return true
  } catch {
    return false
  }
}

/** What is over once this visit counts. */
export function endingOf(meta: MatchMeta, events: MatchEvent[], state: MatchState, visit: VisitInput): 'match' | 'leg' | 'last' | null {
  try {
    const next = replay(meta.config, engineSides(meta), [...events, { id: 'preview', type: 'visit', payload: visit }])
    // Alone there is no match to end, it was the last round.
    if (next.status === 'finished') return meta.sides.length > 1 ? 'match' : 'last'
    return next.legs.length > state.legs.length ? 'leg' : null
  } catch {
    return null
  }
}

/** The board as if the visit ended after these darts. Undefined where that says nothing yet. */
export function sidesAfter(
  meta: MatchMeta,
  events: MatchEvent[],
  state: MatchState,
  darts: DartCode[],
): MatchState['sides'] | undefined {
  if (state.thrower === null) return undefined
  try {
    // A visit that ends early takes no more darts.
    const padded = isComplete(meta, events, state.thrower, darts) ? darts : [...darts, 'M', 'M', 'M'].slice(0, 3)
    const next = withVisit(meta, events, state.thrower, padded)
    const visit = next.visits[next.visits.length - 1]
    // Points are taken away for a visit without a hit, not for the darts that are still to come.
    if (visit.bust) return undefined
    if (next.legs.length === state.legs.length || next.status === 'finished') return next.sides
    // The last visit of a leg: the engine has cleared the board already.
    return state.sides.map((side, i) => (i === visit.side ? { ...side, points: visit.after } : side))
  } catch {
    return undefined
  }
}

/** What the darts still in hand are thrown at, the same target once only. */
export function aimsOf(config: GameConfig, state: MatchState, darts: readonly DartCode[]): Target[] {
  const next = nextTarget(config, state, darts)
  if (next === null) return []
  if (config.mode === 'jdc') {
    const round = state.visits.length + 1
    if (round <= regularRounds(config)) return [...new Set(roundTargets(config, round)?.slice(Math.min(darts.length, 2)))]
  }
  return [next]
}

export interface TargetKey {
  code: DartCode
  /** Whose number it is, in Killer. */
  side?: number
}

/** A key for every field that has an effect. Anything else is a miss. */
export function targetKeys(config: GameConfig, state: MatchState, darts: readonly DartCode[]): TargetKey[] {
  if (config.mode === 'killer') {
    return config.numbers.flatMap((n, side) => (state.sides[side].points > 0 ? [{ code: `D${n}`, side }] : []))
  }
  const target = nextTarget(config, state, darts)
  if (target === null) return []
  const numbers = Array.from({ length: 20 }, (_, i) => i + 1)
  if (target === 'D') return [...numbers.map((n) => ({ code: `D${n}` })), { code: 'DB' }]
  if (target === 'T') return numbers.map((n) => ({ code: `T${n}` }))
  if (target === 'SB') return [{ code: 'SB' }, { code: 'DB' }]
  if (target.startsWith('S')) return ['S', 'D', 'T'].map((ring) => ({ code: `${ring}${target.slice(1)}` }))
  return [{ code: target }]
}

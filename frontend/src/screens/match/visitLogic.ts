import {
  attemptsPossible,
  isDeadScore,
  minDartsToFinish,
  parseDart,
  possibleTotals,
  satisfies,
  type DartCode,
  type X01Config,
} from '../../engine'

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

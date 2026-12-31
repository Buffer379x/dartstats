import {
  CRICKET_TARGETS,
  isDeadScore,
  minDartsToFinish,
  nextTarget,
  parseDart,
  satisfies,
  suggestCheckouts,
  type CricketConfig,
  type DartCode,
  type GameConfig,
  type MatchEvent,
  type MatchState,
  type SegmentRule,
  type SideState,
  type X01Config,
} from '../engine'
import type { MatchMeta } from '../api/types'
import { BOARD_ORDER, fieldAt, middleOf, type BoardPoint } from '../ui/board'
import { isComplete, previewX01Darts, scoringOf, sidesAfter, targetKeys, type Scoring } from '../screens/match/visitLogic'

/**
 * A bot aims like a player would and misses like one: every dart lands around the point it was
 * thrown at, the closer the stronger the bot. Which field that is follows from the size of the
 * board, so it hits a 5 or a 1 instead of the 20 and seldom something on the other side.
 */

/** Standard deviation of a dart in millimetres in each direction, for every strength. */
const SPREAD = [34.7, 28.7, 23.7, 19.5, 16.6, 14, 12, 10.2, 8.55, 7.2] as const
/** Some legs go better than others. */
const FORM = 0.08

/** The same numbers for the same text, so that reloading or taking back does not throw again. */
function randomFrom(text: string): () => number {
  let state = 2166136261
  for (let i = 0; i < text.length; i++) state = Math.imul(state ^ text.charCodeAt(i), 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let x = Math.imul(state ^ (state >>> 15), state | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/** Two independent values of the normal distribution. */
function normal(random: () => number): [number, number] {
  const radius = Math.sqrt(-2 * Math.log(1 - random()))
  const angle = 2 * Math.PI * random()
  return [radius * Math.cos(angle), radius * Math.sin(angle)]
}

/** Doubles that still leave a double when the dart only hits the single. */
const DOUBLES = [20, 16, 18, 12, 8, 10, 14, 4, 6, 2, 1]
const SETUPS: readonly DartCode[] = ['T20', 'T19', 'T18', 'T17', ...BOARD_ORDER.map((n) => `S${n}`), 'SB']
const setups = new Map<string, DartCode>()

/** Without a way out for the darts in hand: the field that leaves the best one for the visit after. */
function setup(rest: number, out: SegmentRule): DartCode {
  if (rest > 180) return 'T20'
  const key = `${out}${rest}`
  const known = setups.get(key)
  if (known) return known
  let best: { code: DartCode; cost: number } = { code: 'S1', cost: Infinity }
  SETUPS.forEach((code, i) => {
    const after = rest - parseDart(code).value
    if (after <= 0 || isDeadScore(after, out)) return
    const darts = minDartsToFinish(after, out)
    if (darts !== null && darts * 100 > best.cost) return
    const last = darts === null ? undefined : suggestCheckouts(after, darts, out, { limit: 1 })[0].at(-1)?.slice(1)
    const cost = darts === null ? 1000 + after : darts * 100 + (DOUBLES.indexOf(Number(last)) + 12) % 12 + i / 100
    if (cost < best.cost) best = { code, cost }
  })
  setups.set(key, best.code)
  return best.code
}

/** The highest field that opens and leaves something to finish, or finishes at once. */
function opening(rest: number, rules: X01Config): DartCode {
  const rings = rules.in === 'double' ? ['D'] : ['T', 'D']
  const fields = rings.flatMap((ring) => Array.from({ length: 20 }, (_, i) => `${ring}${20 - i}`))
  return (
    fields.find((code) => {
      const dart = parseDart(code)
      return rest === dart.value ? satisfies(dart, rules.out) : !isDeadScore(rest - dart.value, rules.out)
    }) ?? 'D1'
  )
}

function aimAtRest({ rules }: Scoring, rest: number, opened: boolean, dartsLeft: number): DartCode {
  if (!opened) return opening(rest, rules)
  if (rest > 180) return 'T20'
  return suggestCheckouts(rest, dartsLeft, rules.out, { limit: 1 })[0]?.[0] ?? setup(rest, rules.out)
}

/** Closes the highest number first. Whoever is behind scores where the others are still open. */
function aimInCricket({ variant }: CricketConfig, sides: readonly SideState[], own: number): DartCode {
  const marks = (side: SideState, n: number) => side.marks?.[n] ?? 0
  const others = sides.filter((_, i) => i !== own)
  const { points } = sides[own]
  const ahead = others.filter((s) => (variant === 'standard' ? s.points > points : variant === 'cutthroat' && s.points < points))
  // Cut-throat hands points out, so they have to go to somebody who is ahead. Otherwise they are the bot's own.
  const pays = variant === 'cutthroat' ? ahead : others
  const open = CRICKET_TARGETS.find((n) => marks(sides[own], n) < 3)
  const scoring = CRICKET_TARGETS.find((n) => marks(sides[own], n) >= 3 && pays.some((s) => marks(s, n) < 3))
  const target = (ahead.length > 0 ? scoring : undefined) ?? open ?? scoring ?? 20
  return target === 25 ? 'DB' : `T${target}`
}

/** Its own double until it is a killer, then whoever has most lives left. */
function aimInKiller(numbers: readonly number[], sides: readonly SideState[], own: number): DartCode {
  if (!sides[own].opened) return `D${numbers[own]}`
  const lives = sides.map((s, i) => (i === own ? 0 : s.points))
  return `D${numbers[lives.indexOf(Math.max(...lives))]}`
}

function aimAtTarget(config: GameConfig, state: MatchState, darts: readonly DartCode[]): DartCode {
  const target = nextTarget(config, state, darts) ?? 'T20'
  if (target === 'D' || target === 'T') return `${target}20`
  // Any bull will do, so the middle is the safest.
  if (target === 'SB') return 'DB'
  // Where every hit is worth the same, the big field is the best one.
  const everyHitIsOne = config.mode === 'clock' || config.mode === 'targets'
  return target.startsWith('S') && !everyHitIsOne ? `T${target.slice(1)}` : target
}

/** What the next dart is thrown at. */
function aim(meta: MatchMeta, events: MatchEvent[], state: MatchState, darts: DartCode[]): DartCode {
  const { config } = meta
  const own = state.throwerSide ?? 0
  const scoring = scoringOf(config, state.sides[own])
  if (scoring) {
    const { points, opened } = previewX01Darts(scoring.before, scoring.opened, darts, scoring.rules)
    return aimAtRest(scoring, points, opened, 3 - darts.length)
  }
  if (config.mode !== 'cricket' && config.mode !== 'killer') return aimAtTarget(config, state, darts)
  const sides = (darts.length > 0 ? sidesAfter(meta, events, state, darts) : undefined) ?? state.sides
  return config.mode === 'cricket' ? aimInCricket(config, sides, own) : aimInKiller(config.numbers, sides, own)
}

export interface BotDart {
  code: DartCode
  /** Where it landed, to show it. */
  at: BoardPoint
}

/** The visit of the bot whose turn it is. The same as often as it is asked for. */
export function botVisit(meta: MatchMeta, events: MatchEvent[], state: MatchState, level: number): BotDart[] {
  if (state.thrower === null) throw new Error('Nobody is throwing')
  const [form] = normal(randomFrom(`${meta.id} ${state.set} ${state.leg} ${state.thrower}`))
  const spread = SPREAD[level - 1] * Math.exp(FORM * form)
  const random = randomFrom(`${meta.id} ${state.visits.length}`)
  const scoring = scoringOf(meta.config, state.sides[state.throwerSide ?? 0])
  const everyField = scoring !== null || meta.config.mode === 'cricket'
  const { thrower } = state
  const isOver = (darts: DartCode[]) =>
    scoring ? previewX01Darts(scoring.before, scoring.opened, darts, scoring.rules).complete : isComplete(meta, events, thrower, darts)
  const darts: DartCode[] = []
  const points: BoardPoint[] = []
  do {
    const [x, y] = middleOf(aim(meta, events, state, darts))
    const [dx, dy] = normal(random)
    const at: BoardPoint = [x + dx * spread, y + dy * spread]
    const field = fieldAt(at)
    // Where a dart has a target, anything else is entered as a miss, like people do.
    const counts = everyField || targetKeys(meta.config, state, darts).some((key) => key.code === field)
    darts.push(counts ? field : 'M')
    points.push(at)
  } while (!isOver(darts))
  return darts.map((code, i) => ({ code, at: points[i] }))
}

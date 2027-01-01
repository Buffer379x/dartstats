import type { PlayerStats } from '../api/types'
import type { Bobs27Config, CheckoutTrainingConfig, GameConfig, JdcConfig, TargetsConfig } from '../engine'

/** Less than this says nothing yet. */
export const ENOUGH = { attempts: 30, double: 20, darts: 150, visits: 60 } as const
export const ADVICE_DAYS = 90
const MOST = 3

export type Advice = {
  config: GameConfig
} & (
  | { reason: 'finishing'; rate: number; hits: number; attempts: number; usual: number }
  | { reason: 'double'; segment: number; hits: number; attempts: number; others: number }
  | { reason: 'triple'; rate: number; darts: number; usual: number }
  | { reason: 'endgame'; first9: number; average: number }
  | { reason: 'balanced' }
)

const once = { type: 'first_to', legs: 1, sets: 1 } as const
const bobs27: Bobs27Config = { mode: 'bobs27', format: once }
const jdc: JdcConfig = { mode: 'jdc', format: once }
const catch40: CheckoutTrainingConfig = {
  mode: 'checkout', program: 'catch40', out: 'double', targets: Array.from({ length: 40 }, (_, i) => 61 + i), attempts: 40, visits: 2, format: once,
}
const on = (target: string): TargetsConfig => ({ mode: 'targets', targets: [target], visits: 20, format: once })

const between = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value))

/**
 * What goes with an average, rounded: 10 % of the darts at a double at 40 and 40 % at 95, and a triple
 * with 8 % and 34 % of the darts at the 20. See docs/GAME-RULES.md.
 */
const usualCheckout = (average: number) => between(0.05, 0.1 + (average - 40) * 0.0055, 0.42)
const usualTriple = (average: number) => between(0.04, 0.08 + (average - 40) * 0.0047, 0.42)

/** Worth mentioning only when it is clearly below what it is compared with. */
const CLEARLY = 0.75

/**
 * What to train, the weakest first, from the X01 statistics of a player. null: too little is known.
 * Nothing is guessed: every piece of advice carries the figures it comes from.
 */
export function adviceFrom({ x01, checkout, darts }: Pick<PlayerStats, 'x01' | 'checkout' | 'darts'>): Advice[] | null {
  const { average, first9 } = x01
  if (average === null || first9 === null) return null
  /** weight: the share of what would be usual. */
  const found: { weight: number; advice: Advice }[] = []
  let known = false

  const { recordedAttempts: attempts, recordedHits: hits } = checkout
  if (attempts >= ENOUGH.attempts) {
    known = true
    const usual = usualCheckout(average)
    const rate = hits / attempts
    if (rate < CLEARLY * usual) found.push({ weight: rate / usual, advice: { reason: 'finishing', config: bobs27, rate, hits, attempts, usual } })
  }

  const all = checkout.doubles.reduce((sum, d) => ({ hits: sum.hits + d.hits, attempts: sum.attempts + d.attempts }), { hits: 0, attempts: 0 })
  const doubles = checkout.doubles.flatMap((d) => {
    const rest = all.attempts - d.attempts
    if (d.attempts < ENOUGH.double || rest < ENOUGH.double) return []
    const others = (all.hits - d.hits) / rest
    const rate = d.hits / d.attempts
    // Half as good as the others: with so few darts anything less may be chance.
    return others > 0 && rate < others / 2 ? [{ ...d, others, weight: rate / others }] : []
  }).sort((a, b) => a.weight - b.weight)
  if (doubles.length > 0) {
    const { segment, hits, attempts, others, weight } = doubles[0]
    found.push({ weight, advice: { reason: 'double', config: on(segment === 25 ? 'DB' : `D${segment}`), segment, hits, attempts, others } })
  }

  const around = ['S20', 'T20', 'S1', 'T1', 'S5', 'T5'].reduce((sum, code) => sum + (darts[code] ?? 0), 0)
  if (around >= ENOUGH.darts) {
    known = true
    const usual = usualTriple(average)
    const rate = (darts.T20 ?? 0) / around
    if (rate < CLEARLY * usual) found.push({ weight: rate / usual, advice: { reason: 'triple', config: on('T20'), rate, darts: around, usual } })
  }

  if (x01.visits >= ENOUGH.visits && average < CLEARLY * first9) {
    found.push({ weight: average / first9, advice: { reason: 'endgame', config: catch40, first9, average } })
  }

  if (found.length > 0) return found.sort((a, b) => a.weight - b.weight).slice(0, MOST).map((f) => f.advice)
  return known ? [{ reason: 'balanced', config: jdc }] : null
}

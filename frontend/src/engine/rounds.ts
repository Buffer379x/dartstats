import { parseDart } from './darts'
import { possibleTotals } from './finish'
import type { GameMode } from './mode'
import {
  EngineError,
  type BaseballConfig,
  type Bobs27Config,
  type DartCode,
  type HalveItConfig,
  type HighscoreConfig,
  type JdcConfig,
  type ShanghaiConfig,
  type Target,
  type TargetsConfig,
} from './types'

/** Modes in which everybody throws the same number of visits and the points decide. */
export type RoundsConfig =
  | ShanghaiConfig
  | HighscoreConfig
  | HalveItConfig
  | BaseballConfig
  | Bobs27Config
  | JdcConfig
  | TargetsConfig

interface RoundsSideState {
  points: number
  /** Visits thrown in this leg. */
  round: number
}

export const HALVE_IT: readonly Target[] = ['S15', 'S16', 'D', 'S17', 'S18', 'T', 'S19', 'S20', 'SB']

export function isHit(target: Target, code: DartCode): boolean {
  const dart = parseDart(code)
  if (target === 'D') return dart.multiplier === 2
  if (target === 'T') return dart.multiplier === 3
  const aim = parseDart(target)
  return dart.segment === aim.segment && dart.multiplier > 0 && (aim.multiplier === 1 || dart.multiplier === aim.multiplier)
}

const number = (n: number): Target => (n <= 20 ? `S${n}` : 'SB')
const double = (n: number): Target => (n <= 20 ? `D${n}` : 'DB')

/** Visits without tie-break. */
export function regularRounds(config: RoundsConfig): number {
  switch (config.mode) {
    case 'shanghai':
    case 'highscore':
      return config.rounds
    case 'halveit':
    case 'baseball':
      return 9
    case 'bobs27':
      return 21
    case 'jdc':
      return 19
    case 'targets':
      return config.visits
  }
}

/** What the darts of a visit are thrown at. null = everything counts. */
export function roundTargets(config: RoundsConfig, round: number): [Target, Target, Target] | null {
  const all = (target: Target): [Target, Target, Target] => [target, target, target]
  switch (config.mode) {
    case 'highscore':
      return null
    case 'shanghai':
    case 'baseball':
      return all(number(round))
    case 'halveit':
      return all(HALVE_IT[round - 1] ?? 'SB')
    case 'bobs27':
      return all(double(round))
    case 'jdc': {
      if (round <= 6) return all(number(round + 9))
      if (round >= 14) return all(number(round + 1))
      const first = (round - 7) * 3 + 1
      return [double(first), double(first + 1), double(first + 2)]
    }
    case 'targets':
      return all(config.targets[(round - 1) % config.targets.length])
  }
}

function worth(config: RoundsConfig, round: number, code: DartCode): number {
  const dart = parseDart(code)
  if (config.mode === 'baseball') return dart.multiplier
  if (config.mode === 'targets') return 1
  if (config.mode === 'jdc' && round >= 7 && round <= 13) return 50
  return dart.value
}

const isCount = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

export const rounds: GameMode<RoundsConfig, RoundsSideState> = {
  validate(config) {
    const valid =
      config.mode === 'shanghai' ? isCount(config.rounds, 1, 20)
      : config.mode === 'highscore' ? isCount(config.rounds, 1, 50)
      : config.mode === 'targets' ?
        isCount(config.visits, 1, 100) &&
        Array.isArray(config.targets) && config.targets.length >= 1 && config.targets.length <= 21
      : true
    if (!valid) throw new EngineError('invalid_config')
    if (config.mode === 'targets') {
      for (const target of config.targets) if (parseDart(target).multiplier === 0) throw new EngineError('invalid_config')
    }
  },
  initial: (config) => ({ points: config.mode === 'halveit' ? 40 : config.mode === 'bobs27' ? 27 : 0, round: 0 }),
  apply(sides, index, visit, config) {
    const before = sides[index].points
    const round = sides[index].round + 1
    const targets = roundTargets(config, round)
    let score: number
    let marks: number | null = null
    let shanghai = false

    if (visit.kind === 'total') {
      if (targets !== null || visit.bust || visit.total === null || (visit.dartsUsed ?? 3) !== 3 || (visit.doubleAttempts ?? null) !== null) {
        throw new EngineError('invalid_visit')
      }
      if (!possibleTotals(true, 'straight').has(visit.total)) throw new EngineError('impossible_total')
      score = visit.total
    } else {
      const darts = visit.darts.map(parseDart)
      if (darts.length < 3) throw new EngineError('incomplete_visit')
      const hits = darts.filter((d, i) => targets === null || isHit(targets[i], d.code))
      score = hits.reduce((sum, d) => sum + worth(config, round, d.code), 0)
      if (targets !== null) marks = hits.length
      shanghai = new Set(hits.map((d) => d.multiplier)).size === 3
      if (config.mode === 'jdc' && shanghai) score += 100
    }

    let after = before + score
    const bust = marks === 0 && (config.mode === 'halveit' || config.mode === 'bobs27')
    if (bust) {
      after = config.mode === 'halveit' ? Math.ceil(before / 2) : Math.max(0, before - parseDart(double(round)).value)
    }

    const next = sides.map((s, i) => (i === index ? { points: after, round } : s))
    let winner: number | null = null
    if ((config.mode === 'shanghai' && shanghai) || (config.mode === 'bobs27' && after === 0)) winner = index
    else if (round >= regularRounds(config) && next.every((s) => s.round === round)) {
      const best = Math.max(...next.map((s) => s.points))
      const leaders = next.flatMap((s, i) => (s.points === best ? [i] : []))
      if (leaders.length === 1) winner = leaders[0]
    }

    return {
      sides: next,
      winner,
      result: { score, marks, dartsThrown: 3, before, after, bust, checkout: null, doubleAttempts: null },
    }
  },
  view: (state) => ({ points: state.points, opened: true, marks: null }),
}

/** Training programs for one side and one leg. */
export const soloRounds: GameMode<RoundsConfig, RoundsSideState> = { ...rounds, solo: true }

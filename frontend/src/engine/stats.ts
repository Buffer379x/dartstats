import { attemptsPossible, isOneDartFinish } from './finish'
import { regularRounds } from './rounds'
import { perThree } from './summary'
import { hasTargets } from './target'
import type { GameConfig, MatchState, Side, VisitRecord } from './types'
import { dartDetails } from './x01'

/**
 * One participant in one match, in the shapes of the server statistics (PlayerStats).
 * Same calculation as backend/app/Services/Projection.php and PlayerStats.php.
 */
export interface MatchStats {
  legs: { won: number; bestDarts: number | null }
  x01: {
    visits: number
    darts: number
    average: number | null
    first9: number | null
    highestVisit: number | null
    highestOpening: number | null
    deviation: number | null
    ranges: { from: number; to: number; count: number }[]
    count180: number
  }
  checkout: {
    count: number
    highest: number | null
    average: number | null
    over100: number
    rate: number | null
    recordedHits: number
    recordedAttempts: number
    relevantVisits: number
    recordedVisits: number
    /** `darts`: where the darts aimed at this double landed. */
    doubles: { segment: number; hits: number; attempts: number; darts: Record<string, number> }[]
  }
  cricket: { visits: number; darts: number; marksPerRound: number | null }
  /** Every mode except X01 and Cricket. */
  program: {
    /** See bestResult. */
    result: number | null
    /** Darts that had an effect. null where nothing is aimed at. */
    hits: number | null
    darts: number
  } | null
  darts: Record<string, number>
  /** Darts that missed a given target. Where they landed is not known, so they are not part of `darts`. */
  offTarget: number
}

const RANGES = [[0, 39], [40, 59], [60, 99], [100, 139], [140, 179], [180, 180]] as const

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const max = (values: number[]) => (values.length > 0 ? Math.max(...values) : null)

/** Darts of every leg the side has won, or finished. */
function legDartsOf(state: MatchState, side: number, legs: readonly { set: number; leg: number }[]): number[] {
  return legs
    .map((leg) =>
      sum(state.visits.filter((v) => v.side === side && v.set === leg.set && v.leg === leg.leg).map((v) => v.dartsThrown)),
    )
}

const wonLegDarts = (state: MatchState, side: number) =>
  legDartsOf(state, side, state.legs.filter((leg) => leg.winner === side))

/**
 * The figure a mode is compared by from match to match: the best leg, without tie-break rounds.
 * Clock: fewest darts of a leg that was finished, on whichever place. Checkout training: points. null for X01, Cricket and
 * Killer, and for teams.
 */
export function bestResult(config: GameConfig, sides: readonly Side[], state: MatchState, side: number): number | null {
  if (sides[side]?.members.length !== 1) return null
  switch (config.mode) {
    case 'x01':
    case 'cricket':
    case 'killer':
      return null
    case 'clock': {
      const darts = legDartsOf(state, side, state.visits.filter((v) => v.side === side && v.finish))
      return darts.length > 0 ? Math.min(...darts) : null
    }
    case 'checkout':
      return state.sides[side].points
    default: {
      const last = regularRounds(config)
      return max(
        state.legs.flatMap((leg) =>
          state.visits
            .filter((v) => v.side === side && v.set === leg.set && v.leg === leg.leg && v.round <= last)
            .slice(-1)
            .map((v) => v.after),
        ),
      )
    }
  }
}

export function matchStats(config: GameConfig, sides: readonly Side[], state: MatchState, participant: string): MatchStats {
  const side = sides.findIndex((s) => s.members.includes(participant))
  const visits = state.visits.filter((v) => v.participant === participant)
  // As on the server: darts per leg only make sense for a side of one, and not where the rounds are fixed.
  const legDarts = sides[side]?.members.length === 1 && (config.mode === 'x01' || config.mode === 'cricket') ? wonLegDarts(state, side) : []

  const darts: Record<string, number> = {}
  let offTarget = 0
  for (const code of visits.flatMap((v) => v.darts ?? [])) {
    // "Not the target" says nothing about where the dart went.
    if (code === 'M' && hasTargets(config)) offTarget++
    else darts[code] = (darts[code] ?? 0) + 1
  }

  const x01Visits = config.mode === 'x01' ? visits : []
  const cricketVisits = config.mode === 'cricket' ? visits : []
  const scores = x01Visits.map((v) => v.score)
  const thrown = sum(x01Visits.map((v) => v.dartsThrown))
  const opening = x01Visits.filter((v) => v.round <= 3)
  const mean = scores.length > 0 ? sum(scores) / scores.length : 0

  const doubles = new Map<number, MatchStats['checkout']['doubles'][number]>()
  let relevantVisits = 0
  let recordedVisits = 0
  if (config.mode === 'x01') {
    const isOpen = (v: VisitRecord) => v.before !== config.start || config.in === 'straight'
    for (const v of x01Visits) {
      if (attemptsPossible(v.before, v.after, v.bust, config.out, isOpen(v), config.in, v.dartsThrown)) {
        relevantVisits++
        if (v.doubleAttempts !== null) recordedVisits++
      }
      for (const d of dartDetails(v.before, isOpen(v), v.darts ?? [], config)) {
        // Where other fields end the leg as well, nobody knows what a miss was aimed at.
        if (!d.attempt || config.out !== 'double' || !isOneDartFinish(d.before, 'double')) continue
        const segment = d.before / 2
        const entry = doubles.get(segment) ?? { segment, hits: 0, attempts: 0, darts: {} }
        entry.attempts++
        entry.darts[d.code] = (entry.darts[d.code] ?? 0) + 1
        if (d.hit) entry.hits++
        doubles.set(segment, entry)
      }
    }
  }

  const checkouts = x01Visits.flatMap((v) => (v.checkout !== null ? [v.checkout] : []))
  const recorded = x01Visits.filter((v) => v.doubleAttempts !== null)
  const recordedHits = recorded.filter((v) => v.checkout !== null).length
  const recordedAttempts = sum(recorded.map((v) => v.doubleAttempts ?? 0))
  const cricketDarts = sum(cricketVisits.map((v) => v.dartsThrown))

  return {
    legs: { won: state.sides[side]?.legsTotal ?? 0, bestDarts: legDarts.length > 0 ? Math.min(...legDarts) : null },
    x01: {
      visits: x01Visits.length,
      darts: thrown,
      average: perThree(sum(scores), thrown),
      first9: perThree(sum(opening.map((v) => v.score)), sum(opening.map((v) => v.dartsThrown))),
      highestVisit: max(scores),
      highestOpening: max(x01Visits.filter((v) => v.round === 1).map((v) => v.score)),
      deviation: scores.length > 0 ? Math.sqrt(sum(scores.map((s) => (s - mean) ** 2)) / scores.length) : null,
      ranges: RANGES.map(([from, to]) => ({ from, to, count: scores.filter((s) => s >= from && s <= to).length })),
      count180: scores.filter((s) => s === 180).length,
    },
    checkout: {
      count: checkouts.length,
      highest: max(checkouts),
      average: checkouts.length > 0 ? sum(checkouts) / checkouts.length : null,
      over100: checkouts.filter((c) => c > 100).length,
      rate: recordedAttempts > 0 ? recordedHits / recordedAttempts : null,
      recordedHits,
      recordedAttempts,
      relevantVisits,
      recordedVisits,
      doubles: [...doubles.values()].sort((a, b) => a.segment - b.segment),
    },
    cricket: {
      visits: cricketVisits.length,
      darts: cricketDarts,
      marksPerRound: perThree(sum(cricketVisits.map((v) => v.marks ?? 0)), cricketDarts),
    },
    program:
      config.mode === 'x01' || config.mode === 'cricket'
        ? null
        : {
            result: bestResult(config, sides, state, side),
            hits: hasTargets(config) ? sum(visits.map((v) => v.marks ?? 0)) : null,
            darts: sum(visits.map((v) => v.dartsThrown)),
          },
    darts,
    offTarget,
  }
}

import type { MatchState, VisitRecord } from './types'

/** Figures of one participant in one match. null = not recorded or not applicable. */
export interface ParticipantSummary {
  participant: string
  visits: number
  darts: number
  points: number
  average: number | null
  first9: number | null
  highest: number | null
  count60: number
  count100: number
  count140: number
  count180: number
  checkouts: number
  highestCheckout: number | null
  /** Both null unless attempts were recorded for every visit where they matter. */
  doubleHits: number | null
  doubleAttempts: number | null
  marks: number | null
  marksPerRound: number | null
}

export const perThree = (points: number, darts: number) => (darts > 0 ? (points / darts) * 3 : null)

function summarizeOne(participant: string, visits: VisitRecord[]): ParticipantSummary {
  const darts = visits.reduce((n, v) => n + v.dartsThrown, 0)
  const points = visits.reduce((n, v) => n + v.score, 0)
  const opening = visits.filter((v) => v.round <= 3)
  const cricket = visits.some((v) => v.marks !== null)
  const attemptsKnown = !cricket && visits.length > 0 && visits.every((v) => v.doubleAttempts !== null)
  const checkouts = visits.filter((v) => v.checkout !== null)
  const marks = cricket ? visits.reduce((n, v) => n + (v.marks ?? 0), 0) : null
  const inRange = (from: number, to: number) => visits.filter((v) => !cricket && v.score >= from && v.score < to).length
  return {
    participant,
    visits: visits.length,
    darts,
    points,
    average: cricket ? null : perThree(points, darts),
    first9: cricket
      ? null
      : perThree(
          opening.reduce((n, v) => n + v.score, 0),
          opening.reduce((n, v) => n + v.dartsThrown, 0),
        ),
    highest: visits.length > 0 ? Math.max(...visits.map((v) => v.score)) : null,
    count60: inRange(60, 100),
    count100: inRange(100, 140),
    count140: inRange(140, 180),
    count180: inRange(180, 181),
    checkouts: checkouts.length,
    highestCheckout: checkouts.length > 0 ? Math.max(...checkouts.map((v) => v.checkout as number)) : null,
    doubleHits: attemptsKnown ? checkouts.length : null,
    doubleAttempts: attemptsKnown ? visits.reduce((n, v) => n + (v.doubleAttempts ?? 0), 0) : null,
    marks,
    marksPerRound: marks === null ? null : perThree(marks, darts),
  }
}

/** The same figures for a whole side, so a team counts as one. */
export function summarizeSides(state: MatchState): ParticipantSummary[] {
  return state.sides.map((_, side) => summarizeOne(String(side), state.visits.filter((v) => v.side === side)))
}

export function summarize(state: MatchState, participants: readonly string[]): ParticipantSummary[] {
  return participants.map((id) => summarizeOne(id, state.visits.filter((v) => v.participant === id)))
}

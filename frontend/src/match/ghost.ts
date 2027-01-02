import type { Ghost, GhostKind, GhostLeg, GhostRules, GhostVisit } from '../api/types'
import { regularRounds, type GameConfig, type MatchState, type RoundsConfig, type VisitRecord } from '../engine'
import { programKey } from '../ui/modes'

/**
 * The ghost throws legs the player has really played, visit by visit, see backend/app/Services/Ghosts.php.
 * Nothing is added: a sum stays a sum, and where a dart was in its field nobody knows.
 */

/** Only where the throws of the others change nothing. */
const MODES: readonly string[] = ['x01', 'shanghai', 'highscore', 'halveit', 'baseball', 'clock']

export const canHaveGhost = (config: GameConfig) => MODES.includes(config.mode)

export const ghostRules = (all: readonly GhostRules[] | undefined, config: GameConfig): GhostRules | undefined =>
  all?.find((g) => programKey(g.config) === programKey(config))

/** The ghost of this kind, or the first one there is. */
export function ghostOf(rules: GhostRules | undefined, kind: GhostKind): Ghost | null {
  const found = rules?.kinds.find((k) => k.kind === kind) ?? rules?.kinds.find((k) => k.kind === 'random') ?? rules?.kinds[0]
  return rules && found ? { kind: found.kind, legs: found.legs.map((i) => rules.legs[i]) } : null
}

/** Chosen by hand, without what is only there to recognise them by. */
export const chosenGhost = (legs: readonly GhostLeg[]): Ghost => ({
  kind: 'chosen',
  legs: legs.map(({ date, result, darts, visits }) => ({ date, result, darts, visits })),
})

/** Tells legs apart by what was thrown. Of several in one match that are alike in all of it, each counts. */
export function legKeys(legs: readonly GhostLeg[]): string[] {
  const seen = new Map<string, number>()
  return legs.map((leg) => {
    const thrown = `${leg.date}/${leg.visits.map((v) => (v.kind === 'darts' ? v.darts.join() : `${v.total}:${v.dartsUsed}:${v.doubleAttempts}`)).join(' ')}`
    const before = seen.get(thrown) ?? 0
    seen.set(thrown, before + 1)
    return `${thrown}#${before}`
  })
}

/** What the legs amount to on average: three darts in X01, darts around the clock, otherwise points. */
export function ghostAverage(config: GameConfig, legs: readonly GhostLeg[]): number {
  const sum = (key: 'result' | 'darts') => legs.reduce((total, leg) => total + leg[key], 0)
  return config.mode === 'x01' ? (3 * config.start * legs.length) / sum('darts') : sum('result') / legs.length
}

/** Nothing is recorded for a tie-break, so the ghost does not score there. */
const NOTHING: GhostVisit = { kind: 'darts', darts: ['M', 'M', 'M'] }

const inTieBreak = (config: GameConfig, round: number) =>
  config.mode !== 'x01' && config.mode !== 'clock' && round > regularRounds(config as RoundsConfig)

const isSame = (thrown: VisitRecord, visit: GhostVisit) =>
  visit.kind === 'darts'
    ? thrown.kind === 'darts' && thrown.darts?.join() === visit.darts.join()
    : thrown.kind === 'total' && (visit.total === null ? thrown.bust : !thrown.bust && thrown.score === visit.total)

/**
 * The visit of the ghost whose turn it is, and when it was thrown. Each leg of the match is another
 * one of its legs. null if its legs are not on this device, or if somebody has entered something else
 * for it in this leg: then nothing is made up, and the rest of the leg has to be entered too.
 */
export function ghostVisit(config: GameConfig, ghost: Ghost | null | undefined, state: MatchState): { visit: GhostVisit; date: string | null } | null {
  const leg = ghost?.legs[state.legs.length % ghost.legs.length]
  if (!leg) return null
  const thrown = state.visits.filter((v) => v.participant === state.thrower && v.set === state.set && v.leg === state.leg)
  if (thrown.some((v, i) => leg.visits[i] && !isSame(v, leg.visits[i]))) return null
  const visit = leg.visits[thrown.length]
  if (visit) return { visit, date: leg.date }
  return inTieBreak(config, thrown.length + 1) ? { visit: NOTHING, date: null } : null
}

/** Which of its visits the ghost has thrown where: event to leg of the match and round. */
function turnsOf(state: MatchState, ghost: string): Map<string, string> {
  const legs = [...new Set(state.visits.map((v) => `${v.set}/${v.leg}`))]
  return new Map(state.visits.filter((v) => v.participant === ghost).map((v) => [v.eventId, `${legs.indexOf(`${v.set}/${v.leg}`)}/${v.round}`]))
}

/**
 * A correction that ends a leg earlier or later moves the visits after it into another leg. The ghost
 * would go on with one leg after it has started another. Taking back to there works instead.
 */
export function movesGhost(before: MatchState, after: MatchState, ghost: string): boolean {
  const turns = turnsOf(after, ghost)
  return [...turnsOf(before, ghost)].some(([event, turn]) => turns.get(event) !== turn)
}

/** For another match: goes on where this one ended. Who plays against the best legs wants to meet the best one again. */
export function nextGhost(ghost: Ghost, legsPlayed: number): Ghost {
  if (ghost.kind === 'best') return ghost
  const from = legsPlayed % ghost.legs.length
  return { ...ghost, legs: [...ghost.legs.slice(from), ...ghost.legs.slice(0, from)] }
}

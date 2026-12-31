import { checkoutTraining } from './checkoutTraining'
import { clock } from './clock'
import { cricket } from './cricket'
import { killer } from './killer'
import type { GameMode } from './mode'
import { rounds, soloRounds } from './rounds'
import {
  EngineError,
  type GameConfig,
  type LegRecord,
  type MatchEvent,
  type MatchFormat,
  type MatchState,
  type Side,
  type VisitInput,
  type VisitRecord,
} from './types'
import { x01 } from './x01'

export const MAX_SIDES = 16
export const MAX_MEMBERS = 8
/** With fewer sides nobody is left to play against. */
export const MIN_SIDES_FOR_PLACES = 3

// The registry is the only place that knows all modes. The concrete side state is
// private to each mode, hence the cast.
const modes = {
  x01,
  cricket,
  shanghai: rounds,
  highscore: rounds,
  halveit: rounds,
  baseball: rounds,
  clock,
  killer,
  bobs27: soloRounds,
  jdc: soloRounds,
  targets: soloRounds,
  checkout: checkoutTraining,
} as unknown as Record<string, GameMode<GameConfig, unknown>>

interface EffectiveVisit {
  id: string
  /** 'stop' = the remaining places are not played out. */
  input: VisitInput | 'stop'
}

const isInt = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

export function validateSetup(config: GameConfig, sides: readonly Side[]): void {
  const mode = typeof config.mode === 'string' && Object.hasOwn(modes, config.mode) ? modes[config.mode] : undefined
  if (!mode) throw new EngineError('invalid_config')
  mode.validate(config, sides.length)
  const format: MatchFormat | undefined = config.format
  if (
    !format ||
    !['best_of', 'first_to'].includes(format.type) ||
    !isInt(format.legs, 1, 99) ||
    !isInt(format.sets, 1, 99)
  ) {
    throw new EngineError('invalid_config')
  }
  const members = sides.flatMap((s) => s.members)
  if (
    sides.length < 1 ||
    sides.length > MAX_SIDES ||
    sides.some((s) => s.members.length < 1 || s.members.length > MAX_MEMBERS) ||
    new Set(members).size !== members.length
  ) {
    throw new EngineError('invalid_sides')
  }
  if (format.type === 'best_of' && (sides.length > 2 || format.legs % 2 === 0 || format.sets % 2 === 0)) {
    throw new EngineError('invalid_config')
  }
  if (
    format.places !== undefined &&
    (format.places !== true || !mode.places || sides.length < MIN_SIDES_FOR_PLACES || format.legs > 1 || format.sets > 1)
  ) {
    throw new EngineError('invalid_config')
  }
  if (mode.solo && sides.length > 1) throw new EngineError('invalid_sides')
  if (mode.solo && (format.legs > 1 || format.sets > 1)) throw new EngineError('invalid_config')
}

const target = (format: MatchFormat, count: number) =>
  format.type === 'best_of' ? Math.floor(count / 2) + 1 : count

/** Whether the places can be played out in a mode. */
export const canPlayPlaces = (mode: string) => Object.hasOwn(modes, mode) && modes[mode].places === true

/** Applies undo and amend events, leaving the list of visits that count. */
export function effectiveVisits(events: readonly MatchEvent[]): EffectiveVisit[] {
  const visits: EffectiveVisit[] = []
  const seen = new Set<string>()
  const visitOf = (input: VisitInput) => {
    if (typeof input !== 'object' || input === null) throw new EngineError('invalid_visit')
    return input
  }
  for (const event of events) {
    if (seen.has(event.id)) throw new EngineError('invalid_visit')
    seen.add(event.id)
    if (event.type === 'visit') {
      visits.push({ id: event.id, input: visitOf(event.payload) })
    } else if (event.type === 'undo') {
      if (visits.length === 0) throw new EngineError('nothing_to_undo')
      visits.pop()
    } else if (event.type === 'stop') {
      if (Object.keys(event.payload ?? { missing: true }).length > 0) throw new EngineError('invalid_visit')
      visits.push({ id: event.id, input: 'stop' })
    } else {
      const index = visits.findIndex((v) => v.id === event.payload.target && v.input !== 'stop')
      if (index < 0) throw new EngineError('unknown_target')
      visits[index] = { id: visits[index].id, input: visitOf(event.payload.visit) }
    }
  }
  return visits
}

export function replay(config: GameConfig, sides: readonly Side[], events: readonly MatchEvent[]): MatchState {
  validateSetup(config, sides)
  const mode = modes[config.mode]
  const count = sides.length
  const legsNeeded = target(config.format, config.format.legs)
  const setsNeeded = target(config.format, config.format.sets)

  const score = sides.map(() => ({ setsWon: 0, legsWon: 0, legsTotal: 0 }))
  const legs: LegRecord[] = []
  const records: VisitRecord[] = []
  let set = 1
  let leg = 1
  let starter = 0
  let current = 0
  let winner: number | null = null
  let modeStates = sides.map(() => mode.initial(config))
  let thrown = sides.map(() => 0)
  const places: (number | null)[] = sides.map(() => null)

  const throwerOf = (side: number) => {
    const members = sides[side].members
    // Shift the first thrower of a team every full rotation of leg starters.
    const offset = Math.floor(legs.length / count)
    return members[(thrown[side] + offset) % members.length]
  }

  // Places are played out in one leg, so its winner has won the match.
  const endWithPlaces = (first: number) => {
    legs.push({ set, leg, starter, winner: first })
    score[first] = { setsWon: 1, legsWon: 1, legsTotal: 1 }
    winner = first
  }

  for (const { id, input } of effectiveVisits(events)) {
    if (winner !== null) throw new EngineError('match_finished')
    if (input === 'stop') {
      const first = places.indexOf(1)
      if (first < 0) throw new EngineError('invalid_visit')
      endWithPlaces(first)
      continue
    }
    if (input.participant !== throwerOf(current)) throw new EngineError('wrong_thrower')
    if (input.kind === 'darts') {
      if (!Array.isArray(input.darts) || input.darts.length < 1 || input.darts.length > 3) {
        throw new EngineError('invalid_visit')
      }
    } else if (input.kind !== 'total') {
      throw new EngineError('invalid_visit')
    }

    const outcome = mode.apply(modeStates, current, input, config)
    modeStates = outcome.sides ?? modeStates.map((s, i) => (i === current ? outcome.own : s))
    thrown[current]++
    const legWinner = outcome.winner === 'self' ? current : outcome.winner
    records.push({
      eventId: id,
      participant: input.participant,
      side: current,
      set,
      leg,
      round: thrown[current],
      kind: input.kind,
      darts: input.kind === 'darts' ? [...input.darts] : null,
      ...outcome.result,
      finish: legWinner !== null,
    })

    if (config.format.places && legWinner !== null) {
      places[legWinner] = places.filter((p) => p !== null).length + 1
      if (places[legWinner] === count - 1) {
        places[places.indexOf(null)] = count
        endWithPlaces(places.indexOf(1))
        continue
      }
    }
    if (legWinner === null || config.format.places) {
      do current = (current + 1) % count
      while (places[current] !== null || mode.out?.(modeStates[current]))
      continue
    }

    legs.push({ set, leg, starter, winner: legWinner })
    score[legWinner].legsWon++
    score[legWinner].legsTotal++
    const setWon = score[legWinner].legsWon >= legsNeeded
    if (setWon) score[legWinner].setsWon++
    if (setWon && score[legWinner].setsWon >= setsNeeded) {
      winner = legWinner
      continue
    }
    if (setWon) {
      for (const s of score) s.legsWon = 0
      set++
      leg = 1
    } else {
      leg++
    }
    // Sets are opened in turn, and within a set the legs are.
    starter = (set - 1 + leg - 1) % count
    current = starter
    modeStates = sides.map(() => mode.initial(config))
    thrown = sides.map(() => 0)
  }

  return {
    status: winner === null ? 'live' : 'finished',
    set,
    leg,
    starter,
    throwerSide: winner === null ? current : null,
    thrower: winner === null ? throwerOf(current) : null,
    sides: score.map((s, i) => ({
      ...s,
      ...mode.view(modeStates[i]),
      ...(config.format.places ? { place: places[i] } : {}),
    })),
    legs,
    visits: records,
    winner,
  }
}

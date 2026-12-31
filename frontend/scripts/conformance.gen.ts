import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  ALL_DARTS, attemptsPossible, EngineError, isHit, matchStats, nextTarget, minDartsToFinish, possibleTotals, replay,
  type GameConfig, type MatchEvent, type MatchState, type MatchStats, type Side, type VisitInput,
} from '../src/engine/index.ts'

/** Deterministic random numbers, so regenerating without rule changes gives no diff. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Vector {
  name: string
  config: GameConfig
  sides: Side[]
  events: MatchEvent[]
  expected: MatchState | { error: string }
  /** By participant, finished matches only. Compared with the server statistics in MatchTest.php. */
  stats?: Record<string, MatchStats>
}

const rules = ['straight', 'double', 'master'] as const

/** X01 and Cricket first, all other modes after them. */
const CLASSIC = 150
/** From here on the places are played out. */
const PLACES = CLASSIC + 120

function randomVisit(state: MatchState, config: GameConfig, rnd: () => number): VisitInput {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const participant = state.thrower as string
  if (config.mode === 'x01' && rnd() < 0.5) {
    const left = state.sides[state.throwerSide as number].points
    const roll = rnd()
    const optional = <T,>(value: T) => (rnd() < 0.5 ? value : null)
    if (roll < 0.05) return { participant, kind: 'total', total: null, bust: true, dartsUsed: optional(1 + Math.floor(rnd() * 3)) }
    const total = left <= 170 && roll < 0.6 ? left : Math.floor(rnd() * 181)
    return {
      participant, kind: 'total', total,
      dartsUsed: total === left ? 1 + Math.floor(rnd() * 3) : null,
      doubleAttempts: optional(Math.floor(rnd() * 3)),
    }
  }
  const darts: string[] = []
  if (config.mode !== 'x01' && config.mode !== 'cricket') return programVisit(state, config, rnd)
  const count = rnd() < 0.7 ? 3 : 1 + Math.floor(rnd() * 2)
  const cricketDarts = ALL_DARTS.filter((d) => d.segment >= 15)
  while (darts.length < count) {
    if (config.mode === 'cricket') darts.push(pick(cricketDarts).code)
    else {
      const left = state.sides[state.throwerSide as number].points
      const exact = ALL_DARTS.filter((d) => d.value === left)
      darts.push(exact.length > 0 && rnd() < 0.5 ? pick(exact).code : pick(ALL_DARTS).code)
    }
  }
  return { participant, kind: 'darts', darts }
}

/** Half of the darts hit what they are thrown at, so that legs come to an end. */
function programVisit(state: MatchState, config: GameConfig, rnd: () => number): VisitInput {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const participant = state.thrower as string
  if (config.mode === 'highscore' && rnd() < 0.5) return { participant, kind: 'total', total: Math.floor(rnd() * 181) }
  if (rnd() < 0.02) return { participant, kind: 'total', total: 26 }
  const darts: string[] = []
  const count = rnd() < 0.95 ? 3 : 1 + Math.floor(rnd() * 2)
  let left = state.sides[state.throwerSide as number].task?.rest ?? 0
  while (darts.length < count) {
    const target = nextTarget(config, state, darts)
    const good =
      config.mode === 'killer' ? config.numbers.map((n) => `D${n}`)
      : config.mode === 'checkout' ? ALL_DARTS.filter((d) => d.value === left || (left > 60 && d.value === 60)).map((d) => d.code)
      : target ? ALL_DARTS.filter((d) => isHit(target, d.code)).map((d) => d.code)
      : []
    const code = good.length > 0 && rnd() < 0.6 ? pick(good) : pick(ALL_DARTS).code
    darts.push(code)
    left -= ALL_DARTS.find((d) => d.code === code)?.value ?? 0
    // An early end is only valid when it ends the leg. Try it both ways.
    if (config.mode === 'checkout' && left <= 0 && rnd() < 0.9) break
  }
  return { participant, kind: 'darts', darts }
}

function randomProgram(index: number, rnd: () => number): { config: GameConfig; sides: number } {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const one = { type: 'first_to' as const, legs: 1, sets: 1 }
  const format = { ...one, legs: pick([1, 1, 2]) }
  const sides = 1 + Math.floor(rnd() * 3)
  switch (index % 10) {
    case 0: return { sides, config: { mode: 'shanghai', rounds: pick([3, 7, 20]), format } }
    case 1: return { sides, config: { mode: 'highscore', rounds: pick([2, 5]), format } }
    case 2: return { sides, config: { mode: 'halveit', format } }
    case 3: return { sides, config: { mode: 'baseball', format } }
    case 4: return { sides, config: { mode: 'clock', hit: pick(['any', 'double', 'triple'] as const), format } }
    case 5: return { sides: sides + 1, config: { mode: 'killer', lives: pick([1, 3]), numbers: [20, 5, 1, 12].slice(0, sides + 1), format } }
    case 6: return { sides: 1, config: { mode: 'bobs27', format: one } }
    case 7: return { sides: 1, config: { mode: 'jdc', format: one } }
    case 8: return { sides: 1, config: { mode: 'targets', targets: pick([['S20'], ['D16', 'D8', 'DB'], ['T20', 'SB']]), visits: pick([4, 10]), format: one } }
    default: {
      const program = pick(['catch40', 'ladder', 'fixed', 'random'] as const)
      const targets = { catch40: [61, 62, 63, 64, 65, 66], ladder: [40], fixed: [60], random: [32, 81, 170, 24] }[program]
      return { sides: 1, config: { mode: 'checkout', program, targets, attempts: 6, visits: pick([1, 2, 3]), out: pick(rules), format: one } }
    }
  }
}

function randomPlaces(index: number, rnd: () => number): { config: GameConfig; sides: number } {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const format = { type: 'first_to' as const, legs: 1, sets: 1, places: true as const }
  const sides = 3 + Math.floor(rnd() * 3)
  return index % 3 === 0
    ? { sides, config: { mode: 'clock', hit: 'any', format } }
    : { sides, config: { mode: 'x01', start: pick([41, 61, 101]), in: pick(['straight', 'straight', 'double']), out: pick(rules), format } }
}

function randomMatch(index: number): Vector[] {
  const rnd = mulberry32(1000 + index)
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const program = index >= PLACES ? randomPlaces(index, rnd) : index >= CLASSIC ? randomProgram(index, rnd) : null
  const count = program?.sides ?? 1 + Math.floor(rnd() * 4)
  let id = 0
  const sides: Side[] = Array.from({ length: count }, () => ({
    members: Array.from({ length: 1 + Math.floor(rnd() * 2) }, () => `p${++id}`),
  }))
  const bestOf = count <= 2 && rnd() < 0.5
  const format = {
    type: bestOf ? ('best_of' as const) : ('first_to' as const),
    legs: bestOf ? pick([1, 3]) : pick([1, 2]),
    sets: bestOf ? pick([1, 3]) : pick([1, 2]),
  }
  const config: GameConfig = program ? program.config : index % 3 === 2
    ? { mode: 'cricket', variant: pick(['standard', 'cutthroat', 'noscore'] as const), format }
    : { mode: 'x01', start: pick([61, 101, 170, 301]), in: pick(rules), out: pick(rules), format }

  const vectors: Vector[] = []
  const events: MatchEvent[] = []
  let state = replay(config, sides, events)
  let rejected = 0
  for (let step = 0; step < (program ? 200 : 90) && state.status === 'live'; step++) {
    const roll = rnd()
    let event: MatchEvent
    if (roll < 0.04 && state.visits.length > 0) event = { id: `e${step}`, type: 'undo', payload: {} }
    else if (roll < 0.08 && state.visits.length > 0) {
      const old = pick(state.visits)
      const visit = { ...randomVisit(state, config, rnd), participant: old.participant } as VisitInput
      event = { id: `e${step}`, type: 'amend', payload: { target: old.eventId, visit } }
    } else if (index >= PLACES && roll < 0.1) event = { id: `e${step}`, type: 'stop', payload: {} }
    else event = { id: `e${step}`, type: 'visit', payload: randomVisit(state, config, rnd) }
    try {
      state = replay(config, sides, [...events, event])
      events.push(event)
    } catch (error) {
      if (!(error instanceof EngineError)) throw error
      if (rejected++ < 2) {
        vectors.push({ name: `random-${index}-rejects-${rejected}`, config, sides, events: [...events, event], expected: { error: error.code } })
      }
    }
  }
  const stats = state.status === 'finished'
    ? Object.fromEntries(sides.flatMap((s) => s.members).map((p) => [p, matchStats(config, sides, state, p)]))
    : undefined
  vectors.unshift({ name: `random-${index}`, config, sides, events, expected: state, stats })
  return vectors
}

/** Setups that both sides have to refuse, and why. */
function badSetups(): Vector[] {
  const format = { type: 'first_to', legs: 1, sets: 1 }
  const checkout = { mode: 'checkout', program: 'fixed', targets: [170], attempts: 1, visits: 1, out: 'double', format }
  const setups: [object, number][] = [
    [{ mode: 'nonsense', format }, 1],
    [{ mode: 'shanghai', rounds: 0, format }, 1], [{ mode: 'shanghai', rounds: 21, format }, 1], [{ mode: 'shanghai', format }, 1],
    [{ mode: 'highscore', rounds: 51, format }, 1], [{ mode: 'highscore', rounds: 2.5, format }, 1],
    [{ mode: 'clock', hit: 'bull', format }, 1], [{ mode: 'clock', format }, 1],
    [{ mode: 'killer', lives: 3, numbers: [1], format }, 1], [{ mode: 'killer', lives: 3, numbers: [1, 1], format }, 2],
    [{ mode: 'killer', lives: 3, numbers: [1, 2, 3], format }, 2], [{ mode: 'killer', lives: 0, numbers: [1, 2], format }, 2],
    [{ mode: 'killer', lives: 3, numbers: [1, 21], format }, 2],
    [{ mode: 'bobs27', format }, 2], [{ mode: 'jdc', format: { ...format, legs: 2 } }, 1],
    [{ mode: 'targets', targets: [], visits: 5, format }, 1], [{ mode: 'targets', targets: ['M'], visits: 5, format }, 1],
    [{ mode: 'targets', targets: ['X9'], visits: 5, format }, 1], [{ mode: 'targets', targets: ['S20'], visits: 101, format }, 1],
    [{ ...checkout, program: 'other' }, 1], [{ ...checkout, targets: [1] }, 1], [{ ...checkout, targets: [502] }, 1],
    [{ ...checkout, targets: [] }, 1], [{ ...checkout, attempts: 0 }, 1], [{ ...checkout, visits: 11 }, 1],
    [{ ...checkout, out: 'triple' }, 1], [{ ...checkout, program: 'ladder', targets: [121, 122] }, 1], [checkout, 2],
    [{ mode: 'clock', hit: 'any', format: { ...format, places: true } }, 2],
    [{ mode: 'clock', hit: 'any', format: { ...format, places: false } }, 3],
    [{ mode: 'clock', hit: 'any', format: { ...format, legs: 2, places: true } }, 3],
    [{ mode: 'highscore', rounds: 5, format: { ...format, places: true } }, 3],
    [{ mode: 'cricket', variant: 'standard', format: { ...format, places: true } }, 3],
  ]
  return setups.map(([config, count], i) => {
    const sides = Array.from({ length: count }, (_, n) => ({ members: [`p${n}`] }))
    let error = ''
    try {
      replay(config as GameConfig, sides, [])
    } catch (e) {
      error = (e as EngineError).code
    }
    expect(error, JSON.stringify(config)).not.toBe('')
    return { name: `setup-${i}`, config: config as GameConfig, sides, events: [], expected: { error } }
  })
}

it('writes the conformance vectors', () => {
  const matches = [...Array.from({ length: PLACES + 45 }, (_, i) => randomMatch(i)).flat(), ...badSetups()]
  const finish = rules.flatMap((out) =>
    Array.from({ length: 182 }, (_, remaining) => ({ remaining, out, darts: minDartsToFinish(remaining, out) })),
  )
  const totals = [
    { opened: true, in: 'straight', totals: [...possibleTotals(true, 'straight')].sort((a, b) => a - b) },
    { opened: false, in: 'double', totals: [...possibleTotals(false, 'double')].sort((a, b) => a - b) },
    { opened: false, in: 'master', totals: [...possibleTotals(false, 'master')].sort((a, b) => a - b) },
  ]
  const attempts = rules.flatMap((out) =>
    [[180, 60], [170, 50], [170, 51], [171, 50], [100, 100], [61, 1], [40, 40], [121, 61], [169, 49], [169, 169], [165, 45], [170, 170], [40, 0], [130, 70], [60, 60], [2, 2], [3, 3]].flatMap(([before, after]) =>
      [true, false].flatMap((bust) =>
        [true, false].flatMap((opened) =>
          [1, 3].map((darts) => ({
            before, after, bust, out, opened, in: 'double' as const, darts,
            possible: attemptsPossible(before, after, bust, out, opened, 'double', darts),
          })),
        ),
      ),
    ),
  )
  expect(matches.filter((m) => 'status' in m.expected && m.expected.status === 'finished').length).toBeGreaterThan(30)
  const line = (rows: unknown[]) => '[\n' + rows.map((r) => JSON.stringify(r)).join(',\n') + '\n]'
  writeFileSync(
    new URL('../../shared/conformance/generated.json', import.meta.url),
    `{"matches": ${line(matches)},\n"finish": ${line(finish)},\n"totals": ${line(totals)},\n"attempts": ${line(attempts)}}\n`,
  )
})

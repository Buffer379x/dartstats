import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  ALL_DARTS, attemptsPossible, EngineError, matchStats, minDartsToFinish, possibleTotals, replay,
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

function randomMatch(index: number): Vector[] {
  const rnd = mulberry32(1000 + index)
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  const count = 1 + Math.floor(rnd() * 4)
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
  const config: GameConfig = index % 3 === 2
    ? { mode: 'cricket', variant: pick(['standard', 'cutthroat', 'noscore'] as const), format }
    : { mode: 'x01', start: pick([61, 101, 170, 301]), in: pick(rules), out: pick(rules), format }

  const vectors: Vector[] = []
  const events: MatchEvent[] = []
  let state = replay(config, sides, events)
  let rejected = 0
  for (let step = 0; step < 90 && state.status === 'live'; step++) {
    const roll = rnd()
    let event: MatchEvent
    if (roll < 0.04 && state.visits.length > 0) event = { id: `e${step}`, type: 'undo', payload: {} }
    else if (roll < 0.08 && state.visits.length > 0) {
      const old = pick(state.visits)
      const visit = { ...randomVisit(state, config, rnd), participant: old.participant } as VisitInput
      event = { id: `e${step}`, type: 'amend', payload: { target: old.eventId, visit } }
    } else event = { id: `e${step}`, type: 'visit', payload: randomVisit(state, config, rnd) }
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

it('writes the conformance vectors', () => {
  const matches = Array.from({ length: 150 }, (_, i) => randomMatch(i)).flat()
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

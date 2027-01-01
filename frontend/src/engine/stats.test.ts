import { expect, it } from 'vitest'
import { matchStats, replay, type GameConfig, type MatchEvent, type VisitInput } from './index'

const sides = [{ members: ['a'] }, { members: ['b'] }]
const run = (config: GameConfig, visits: VisitInput[]) => {
  const events: MatchEvent[] = visits.map((payload, i) => ({ id: `e${i}`, type: 'visit', payload }))
  return replay(config, sides, events)
}
const darts = (participant: string, codes: string): VisitInput => ({ participant, kind: 'darts', darts: codes.split(' ') })

// Agreement with the server for random matches is checked in backend/tests/Feature/MatchTest.php.
it('gives heatmap, double rates and checkout rate while the match is still running', () => {
  const config: GameConfig = { mode: 'x01', start: 100, in: 'straight', out: 'double', format: { type: 'first_to', legs: 2, sets: 1 } }
  const state = run(config, [
    darts('a', 'T20 D20'),
    { participant: 'b', kind: 'total', total: 60 },
    darts('a', 'S20 M S20'),
  ])
  expect(state.status).toBe('live')
  const a = matchStats(config, sides, state, 'a')
  expect(a.darts).toMatchObject({ T20: 1, D20: 1 })
  expect(a.legs).toEqual({ won: 1, bestDarts: 2 })
  expect(a.checkout).toMatchObject({ count: 1, highest: 100, rate: 1, doubles: [{ segment: 20, hits: 1, attempts: 1, darts: { D20: 1 } }] })

  // Entered as a sum: no single darts, so nothing is made up.
  const b = matchStats(config, sides, state, 'b')
  expect(b.darts).toEqual({})
  expect(b.checkout).toMatchObject({ rate: null, doubles: [] })
})

it('has no x01 figures for cricket', () => {
  const config: GameConfig = { mode: 'cricket', variant: 'standard', format: { type: 'first_to', legs: 1, sets: 1 } }
  const a = matchStats(config, sides, run(config, [darts('a', 'T20 S20 M')]), 'a')
  expect(a.cricket).toEqual({ visits: 1, darts: 3, marksPerRound: 4 })
  expect(a.x01.average).toBeNull()
  expect(a.darts).toEqual({ T20: 1, S20: 1, M: 1 })
})

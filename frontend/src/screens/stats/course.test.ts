import { expect, it } from 'vitest'
import { replay, type GameConfig, type MatchEvent } from '../../engine'
import { coursesOf, goalOf, hasCourse } from './course'

const format = { type: 'first_to', legs: 2, sets: 1 } as const
const sides = [{ members: ['a'] }, { members: ['b'] }]
const x100: GameConfig = { mode: 'x01', start: 100, in: 'straight', out: 'double', format }
const play = (config: GameConfig, ...visits: [string, ...string[]][]) =>
  replay(config, sides, visits.map(([participant, ...darts], i): MatchEvent => ({ id: String(i), type: 'visit', payload: { participant, kind: 'darts', darts } })))

it('counts X01 upwards to the start value, leg by leg, and a bust adds nothing', () => {
  const state = play(x100, ['a', 'S20', 'M', 'M'], ['b', 'T20', 'S20', 'M'], ['a', 'T20', 'T20'], ['b', 'D10'], ['b', 'T20', 'M', 'M'])
  expect(coursesOf(x100, state)).toEqual([
    { set: 1, leg: 1, sides: [[0, 20, 20], [0, 80, 100]] },
    // Ada has not thrown yet.
    { set: 1, leg: 2, sides: [[0], [0, 60]] },
  ])
  expect(goalOf(x100)).toBe(100)
  expect(coursesOf(x100, play(x100))).toEqual([])
})

it('takes the points of the other games as they are, and knows their goal', () => {
  const shanghai: GameConfig = { mode: 'shanghai', rounds: 7, format: { ...format, legs: 1 } }
  expect(coursesOf(shanghai, play(shanghai, ['a', 'T1', 'S1', 'M'], ['b', 'M', 'M', 'M'], ['a', 'D2', 'M', 'M']))[0].sides).toEqual([[0, 4, 8], [0, 0]])
  expect(goalOf(shanghai)).toBeNull()
  const clock: GameConfig = { mode: 'clock', hit: 'any', format: { ...format, legs: 1 } }
  expect(coursesOf(clock, play(clock, ['a', 'S1', 'D2', 'M']))[0].sides).toEqual([[0, 2], [0]])
  expect(goalOf(clock)).toBe(21)
})

it('is not there where points do not add up', () => {
  const cricket = (variant: string) => ({ mode: 'cricket', variant, format }) as GameConfig
  expect([x100, cricket('standard'), cricket('cutthroat'), cricket('noscore'), { mode: 'killer' } as GameConfig, { mode: 'checkout' } as GameConfig, { mode: 'halveit' } as GameConfig].map(hasCourse))
    .toEqual([true, true, false, false, false, false, true])
})

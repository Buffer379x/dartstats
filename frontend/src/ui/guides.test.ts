import { expect, test } from 'vitest'
import type { DartCode, GameConfig, MatchEvent, MatchState } from '../engine'
import { replay } from '../engine'
import de from '../i18n/de.json'
import en from '../i18n/en.json'
import { GUIDE_FIGURES, GUIDES, type GuideId } from './guides'

const once = { type: 'first_to', legs: 1, sets: 1 } as const
const checkout = (program: 'catch40' | 'ladder' | 'fixed' | 'random', target: number, visits = 3): GameConfig =>
  ({ mode: 'checkout', program, targets: [target], attempts: 10, visits, out: 'double', format: once })

/** The visits in turn, for one side or two. */
function play(config: GameConfig, sides: number, ...visits: DartCode[][]): MatchState {
  const members = Array.from({ length: sides }, (_, i) => `p${i}`)
  const events = visits.map((darts, i): MatchEvent => ({
    id: `e${i}`, type: 'visit', payload: { participant: members[i % sides], kind: 'darts', darts },
  }))
  return replay(config, members.map((id) => ({ members: [id] })), events)
}

const MISS: DartCode[] = ['M', 'M', 'M']
const missed = (n: number) => Array.from({ length: n }, () => MISS)
const own = (state: MatchState) => state.sides[0]

/** What the engine makes of each example, and the number that has to stand in the text. */
const RESULTS: Record<GuideId, (examples: DartCode[][]) => (number | null)[]> = {
  x01: ([out, bust]) => {
    const config: GameConfig = { mode: 'x01', start: 100, in: 'straight', out: 'double', format: once }
    expect(play(config, 2, out).winner).toBe(0)
    const state = play({ ...config, start: 32 }, 2, bust)
    expect(state.visits[0].bust).toBe(true)
    return [40, own(state).points]
  },
  cricket: ([one]) => {
    const state = play({ mode: 'cricket', variant: 'standard', format: once }, 2, one)
    return [own(state).points]
  },
  shanghai: ([one, all]) => {
    const config: GameConfig = { mode: 'shanghai', rounds: 7, format: once }
    expect(play(config, 2, ...missed(8), all).winner).toBe(0)
    return [own(play(config, 2, ...missed(8), one)).points, null]
  },
  clock: ([one]) => {
    const state = play({ mode: 'clock', hit: 'any', format: once }, 2, one)
    expect(own(state).points).toBe(2)
    return [3]
  },
  highscore: ([one]) => [own(play({ mode: 'highscore', rounds: 5, format: once }, 2, one)).points],
  halveit: ([hit, miss]) => {
    const config: GameConfig = { mode: 'halveit', format: once }
    const before = play(config, 1, ['S15', 'M', 'M'])
    expect(own(before).points).toBe(55)
    return [own(play(config, 2, hit)).points, own(play(config, 2, ['S15', 'M', 'M'], MISS, miss)).points]
  },
  baseball: ([one]) => [own(play({ mode: 'baseball', format: once }, 2, ...missed(4), one)).points],
  killer: ([one]) => {
    const state = play({ mode: 'killer', lives: 3, numbers: [8, 14], format: once }, 2, one)
    expect([own(state).opened, own(state).points, state.sides[1].points]).toEqual([true, 3, 2])
    return [14]
  },
  bobs27: (examples) => examples.map((darts) => own(play({ mode: 'bobs27', format: once }, 1, darts)).points),
  jdc: ([numbers, doubles]) => {
    const config: GameConfig = { mode: 'jdc', format: once }
    return [own(play(config, 1, numbers)).points, own(play(config, 1, ...missed(6), doubles)).points]
  },
  targets: ([one]) => {
    expect(own(play({ mode: 'targets', targets: ['T20'], visits: 10, format: once }, 1, one)).points).toBe(1)
    return [null]
  },
  catch40: ([one]) => [own(play(checkout('catch40', 61, 2), 1, one)).points],
  ladder: ([one]) => [own(play(checkout('ladder', 41), 1, one)).task!.target],
  fixed: ([one]) => {
    expect(own(play(checkout('fixed', 121), 1, one)).points).toBe(1)
    return [121]
  },
  random: ([one]) => {
    expect(own(play(checkout('random', 87), 1, one)).points).toBe(1)
    return [36]
  },
}

test.each(GUIDES)('the guide of %s says what the engine does', (id) => {
  const { examples } = GUIDE_FIGURES[id]
  const results = RESULTS[id](examples)
  for (const texts of [de.guide[id], en.guide[id]]) {
    expect(texts.examples).toHaveLength(examples.length)
    texts.examples.forEach((text, i) => {
      if (results[i] !== null) expect(text.match(/\d+/g)).toContain(String(results[i]))
    })
  }
})

test('both languages explain the same', () => {
  for (const id of GUIDES) {
    expect(en.guide[id].steps).toHaveLength(de.guide[id].steps.length)
    expect(en.guide[id].options).toHaveLength(de.guide[id].options.length)
  }
})

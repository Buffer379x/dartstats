import { describe, expect, it } from 'vitest'
import {
  canFinish, EngineError, minDartsToFinish, parseDart, possibleTotals, replay, satisfies, suggestCheckouts, summarize, summarizeSides,
  type CricketConfig, type GameConfig, type MatchEvent, type Side, type VisitInput, type X01Config,
} from './index'

const single = { type: 'first_to', legs: 1, sets: 1 } as const
const x01 = (over: Partial<X01Config> = {}): X01Config => ({
  mode: 'x01', start: 501, in: 'straight', out: 'double', format: single, ...over,
})
const cricket = (over: Partial<CricketConfig> = {}): CricketConfig => ({
  mode: 'cricket', variant: 'standard', format: single, ...over,
})
const solo = (...ids: string[]): Side[] => ids.map((id) => ({ members: [id] }))

/** Plays visits in turn: a number is a quick total, a string a list of darts. */
function play(config: GameConfig, sides: Side[], visits: (number | string | Partial<VisitInput>)[]) {
  const events: MatchEvent[] = []
  for (const [i, v] of visits.entries()) {
    const participant = replay(config, sides, events).thrower ?? sides[0].members[0]
    const payload =
      typeof v === 'number'
        ? { participant, kind: 'total', total: v }
        : typeof v === 'string'
          ? { participant, kind: 'darts', darts: v.split(' ') }
          : { participant, kind: 'total', ...v }
    events.push({ id: `e${i}`, type: 'visit', payload: payload as VisitInput })
  }
  return { state: replay(config, sides, events), events }
}

function codeOf(run: () => unknown) {
  try {
    run()
  } catch (error) {
    if (error instanceof EngineError) return error.code
    throw error
  }
  return null
}

describe('x01', () => {
  it('counts down and rotates any number of players', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    const { state } = play(x01(), solo(...ids), [60, 45, 26, 180, 0, 100, 140, 81, 41])
    expect(state.sides.map((s) => s.points)).toEqual([400, 456, 475, 321, 501, 401, 361, 420])
    expect(state.thrower).toBe('b')
  })

  it.each([
    ['overshoot', 40, 'S20 S15 S10', 'double', 3],
    ['one left', 40, 'S20 S19', 'double', 2],
    ['zero without a double', 40, 'S20 S20', 'double', 2],
    ['treble does not finish double out', 60, 'T20', 'double', 1],
  ])('busts on %s', (_, start, darts, out, thrown) => {
    const { state } = play(x01({ start, out: out as 'double' }), solo('a', 'b'), [darts])
    expect(state.visits[0]).toMatchObject({ bust: true, score: 0, after: start, dartsThrown: thrown })
    expect(state.thrower).toBe('b')
  })

  it('finishes according to the out rule', () => {
    expect(play(x01({ start: 40 }), solo('a'), ['D20']).state.winner).toBe(0)
    expect(play(x01({ start: 60, out: 'master' }), solo('a'), ['T20']).state.winner).toBe(0)
    expect(play(x01({ start: 21, out: 'straight' }), solo('a'), ['S20 S1']).state.winner).toBe(0)
    expect(play(x01({ start: 50 }), solo('a'), ['DB']).state.winner).toBe(0)
    expect(play(x01({ start: 25 }), solo('a'), ['SB']).state.visits[0].bust).toBe(true)
  })

  it('counts nothing before the in rule is met', () => {
    const { state } = play(x01({ in: 'double' }), solo('a'), ['T20 D20 S5', 'S1 S1 S1'])
    expect(state.visits.map((v) => v.score)).toEqual([45, 3])
    expect(play(x01({ in: 'master' }), solo('a'), ['S20 T20 S5']).state.visits[0].score).toBe(65)
    expect(codeOf(() => play(x01({ in: 'double' }), solo('a'), [180]))).toBe('impossible_total')
  })

  it('validates quick totals', () => {
    for (const total of [163, 166, 169, 172, 173, 175, 176, 178, 179, 181, -1, 1.5]) {
      expect(codeOf(() => play(x01(), solo('a'), [total]))).toBe('impossible_total')
    }
    expect(possibleTotals(true, 'straight').size).toBe(181 - 9)
  })

  it('asks for the darts of a checkout only where it matters', () => {
    expect(codeOf(() => play(x01({ start: 100 }), solo('a'), [100]))).toBe('darts_used_required')
    expect(play(x01({ start: 100 }), solo('a'), [{ total: 100, dartsUsed: 2 }]).state.visits[0]).toMatchObject({
      dartsThrown: 2, checkout: 100, doubleAttempts: null,
    })
    expect(play(x01({ start: 170 }), solo('a'), [170]).state.visits[0].dartsThrown).toBe(3)
    expect(codeOf(() => play(x01({ start: 169 }), solo('a'), [{ total: 169, dartsUsed: 3 }]))).not.toBeNull()
    expect(codeOf(() => play(x01({ start: 159 }), solo('a'), [{ total: 159, dartsUsed: 3 }]))).toBe('impossible_checkout')
    expect(codeOf(() => play(x01({ start: 100 }), solo('a'), [{ total: 100, dartsUsed: 1 }]))).toBe('impossible_checkout')
  })

  it('never invents double attempts', () => {
    const { state } = play(x01({ start: 200 }), solo('a'), [60, 100, { total: 0, doubleAttempts: 3 }, 20])
    expect(state.visits.map((v) => v.doubleAttempts)).toEqual([0, null, 3, null])
    expect(summarize(state, ['a'])[0]).toMatchObject({ doubleAttempts: null, doubleHits: null })
  })

  it('counts attempts dart by dart', () => {
    const attempts = (start: number, darts: string) =>
      play(x01({ start }), solo('a'), [darts]).state.visits[0].doubleAttempts
    expect(attempts(40, 'M M D20')).toBe(3)
    expect(attempts(60, 'S20 M D20')).toBe(2)
    expect(attempts(50, 'S10 D20')).toBe(1)
    expect(attempts(50, 'SB S5 D10')).toBe(2)
    expect(attempts(110, 'T20 M M')).toBe(1)
  })

  it('rejects darts after the end and incomplete visits', () => {
    expect(codeOf(() => play(x01({ start: 40 }), solo('a'), ['D20 S1']))).toBe('darts_after_end')
    expect(codeOf(() => play(x01(), solo('a'), ['T20 T20']))).toBe('incomplete_visit')
    expect(codeOf(() => play(x01(), solo('a'), ['T21 T20 T20']))).toBe('invalid_dart')
  })
})

describe('legs, sets and teams', () => {
  it('alternates starters over legs and sets', () => {
    const config = x01({ start: 40, format: { type: 'best_of', legs: 3, sets: 3 } })
    const { state } = play(config, solo('a', 'b'), ['D20', 'M M M', 'D20', 'D20'])
    // a wins leg 1 and leg 2 (b starts), the set goes to a, b opens set 2 and wins.
    expect(state.legs.map((l) => [l.set, l.leg, l.starter, l.winner])).toEqual([[1, 1, 0, 0], [1, 2, 1, 0], [2, 1, 1, 1]])
    expect(state).toMatchObject({ set: 2, leg: 2, thrower: 'a', status: 'live' })
    expect(state.sides.map((s) => [s.setsWon, s.legsWon, s.legsTotal])).toEqual([[1, 0, 2], [0, 1, 1]])
  })

  it('ends best of five legs at three', () => {
    const config = x01({ start: 40, format: { type: 'best_of', legs: 5, sets: 1 } })
    const { state, events } = play(config, solo('a', 'b'), ['D20', 'M M M', 'D20', 'D20'])
    expect(state).toMatchObject({ status: 'finished', winner: 0, thrower: null })
    const more: MatchEvent = { id: 'x', type: 'visit', payload: { participant: 'b', kind: 'total', total: 1 } }
    expect(codeOf(() => replay(config, solo('a', 'b'), [...events, more]))).toBe('match_finished')
  })

  it('rejects ambiguous formats', () => {
    const bestOf = (legs: number, n: number) => () =>
      replay(x01({ format: { type: 'best_of', legs, sets: 1 } }), solo(...'abc'.slice(0, n)), [])
    expect(codeOf(bestOf(4, 2))).toBe('invalid_config')
    expect(codeOf(bestOf(3, 3))).toBe('invalid_config')
    expect(codeOf(() => replay(x01(), solo('a', 'a'), []))).toBe('invalid_sides')
  })

  it('rotates team members and shares the score', () => {
    const sides = [{ members: ['a', 'b'] }, { members: ['c', 'd'] }]
    const { state } = play(x01(), sides, [60, 60, 100, 100, 1])
    expect(state.visits.map((v) => v.participant).join('')).toBe('acbda')
    expect(state.sides[0].points).toBe(340)
    expect(state.thrower).toBe('c')
  })
})

describe('cricket', () => {
  it('scores on open targets only', () => {
    const { state } = play(cricket(), solo('a', 'b'), ['T20 S20 S5', 'T20 M M', 'S20 DB DB'])
    expect(state.sides[0].points).toBe(20 + 25)
    expect(state.visits.map((v) => v.marks)).toEqual([4, 3, 4])
  })

  it('gives points to opponents in cut-throat', () => {
    const { state } = play(cricket({ variant: 'cutthroat' }), solo('a', 'b', 'c'), ['T20 M M', 'T20 M M', 'M M M', 'T20 M M'])
    expect(state.sides.map((s) => s.points)).toEqual([0, 0, 60])
  })

  const closeAll = ['T20 T19 T18', 'M M M', 'T17 T16 T15', 'M M M', 'DB SB']
  it('needs all targets and enough points to win', () => {
    expect(play(cricket(), solo('a', 'b'), closeAll).state.winner).toBe(0)
    const behind = ['T20 T19 T18', 'T17 T17 M', 'M M M', 'M M M', 'T16 T15 T17', 'M M M', 'DB SB M']
    expect(play(cricket(), solo('a', 'b'), behind).state.winner).toBeNull()
    expect(play(cricket({ variant: 'noscore' }), solo('a', 'b'), [...behind.slice(0, 6), 'DB SB']).state.winner).toBe(0)
  })
})

describe('undo and corrections', () => {
  it('restores the previous state, also across a leg', () => {
    const config = x01({ start: 40, format: { type: 'first_to', legs: 2, sets: 1 } })
    const { events } = play(config, solo('a', 'b'), ['M M M', 'D20'])
    const undone = replay(config, solo('a', 'b'), [...events, { id: 'u', type: 'undo', payload: {} }])
    expect(undone).toEqual(replay(config, solo('a', 'b'), events.slice(0, 1)))
    expect(codeOf(() => replay(config, solo('a'), [{ id: 'u', type: 'undo', payload: {} }]))).toBe('nothing_to_undo')
  })

  it('replays later visits after an amendment', () => {
    const { events } = play(x01(), solo('a', 'b'), [60, 45, 100])
    const amend: MatchEvent = {
      id: 'x', type: 'amend', payload: { target: 'e0', visit: { participant: 'a', kind: 'total', total: 26 } },
    }
    const state = replay(x01(), solo('a', 'b'), [...events, amend])
    expect(state.sides[0].points).toBe(375)
    expect(state.visits[2].before).toBe(475)
  })

  it('refuses the wrong thrower', () => {
    expect(codeOf(() => play(x01(), solo('a', 'b'), [{ participant: 'b', total: 60 }]))).toBe('wrong_thrower')
  })
})

describe('checkouts', () => {
  const impossible = [159, 162, 163, 165, 166, 168, 169]
  it('knows every double-out finish', () => {
    for (let n = 2; n <= 180; n++) {
      expect(canFinish(n, 3, 'double'), String(n)).toBe(n <= 170 && !impossible.includes(n))
    }
    expect(minDartsToFinish(180, 'master')).toBe(3)
    expect(minDartsToFinish(1, 'straight')).toBe(1)
    expect(minDartsToFinish(99, 'double')).toBe(3)
  })

  it.each(['straight', 'double', 'master'] as const)('suggests only valid routes (%s out)', (out) => {
    for (let darts = 1; darts <= 3; darts++) {
      for (let n = 1; n <= 181; n++) {
        const routes = suggestCheckouts(n, darts, out)
        expect(routes.length > 0).toBe(canFinish(n, darts, out))
        for (const route of routes) {
          const parsed = route.map(parseDart)
          expect(route.length).toBeLessThanOrEqual(darts)
          expect(parsed.reduce((sum, d) => sum + d.value, 0)).toBe(n)
          expect(satisfies(parsed[parsed.length - 1], out)).toBe(true)
        }
      }
    }
  })

  it('prefers the usual ways', () => {
    const first = (n: number, darts = 3) => suggestCheckouts(n, darts, 'double')[0].join(' ')
    expect(first(170)).toBe('T20 T20 DB')
    expect(first(167)).toBe('T20 T19 DB')
    expect(first(160)).toBe('T20 T20 D20')
    expect(first(100)).toBe('T20 D20')
    expect(first(40)).toBe('D20')
    expect(first(60)).toBe('S20 D20')
    expect(first(141)).toBe('T20 T19 D12')
  })

  it('honours preferred doubles', () => {
    expect(suggestCheckouts(76, 3, 'double', { preferredDoubles: [8] })[0].at(-1)).toBe('D8')
  })
})

describe('summarizeSides', () => {
  it('counts a team as one and keeps what was not recorded unknown', () => {
    const teams: Side[] = [{ members: ['a', 'b'] }, { members: ['c', 'd'] }]
    const { state } = play(x01(), teams, [180, 100, 60, 45, 140])
    const [first, second] = summarizeSides(state)
    expect(first).toMatchObject({ visits: 3, darts: 9, points: 380, highest: 180, count60: 1, count100: 0, count140: 1, count180: 1 })
    expect(first.average).toBeCloseTo(126.67, 2)
    expect(second).toMatchObject({ visits: 2, points: 145, count100: 1, checkouts: 0, highestCheckout: null })
  })

  it('has no average before the first visit', () => {
    const [empty] = summarizeSides(play(x01(), solo('a', 'b'), []).state)
    expect(empty).toMatchObject({ visits: 0, average: null, first9: null, highest: null, doubleAttempts: null })
  })
})

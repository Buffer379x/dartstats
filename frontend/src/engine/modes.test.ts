import { describe, expect, it } from 'vitest'
import { bestResult, EngineError, nextTarget, replay, type DartCode, type GameConfig, type MatchEvent, type MatchState } from '.'

/**
 * Written by hand from docs/GAME-RULES.md. The vectors in shared/conformance only prove that both
 * engines agree with each other.
 */
const once = { type: 'first_to', legs: 1, sets: 1 } as const

function play(config: GameConfig, players: string[], visits: string[]): MatchState {
  const sides = players.map((id) => ({ members: [id] }))
  let state = replay(config, sides, [])
  const events = visits.map((darts, i) => {
    const event = {
      id: String(i),
      type: 'visit' as const,
      payload: { participant: state.thrower!, kind: 'darts' as const, darts: darts.split(' ') as DartCode[] },
    }
    return event
  })
  for (let i = 0; i < events.length; i++) {
    events[i].payload.participant = state.thrower!
    state = replay(config, sides, events.slice(0, i + 1))
  }
  return state
}

const points = (state: MatchState) => state.sides.map((s) => s.points)
const repeat = (n: number, visit: string) => Array.from({ length: n }, () => visit)
const code = (run: () => unknown) => {
  try {
    run()
  } catch (err) {
    return err instanceof EngineError ? err.code : err
  }
  return null
}

describe('Shanghai', () => {
  const config: GameConfig = { mode: 'shanghai', rounds: 7, format: once }

  it('counts only hits of the round and lets the points decide', () => {
    const state = play(config, ['a', 'b'], ['S1 T1 S20', 'M M M', 'D2 M M', 'T2 M M'])
    expect(points(state)).toEqual([8, 6])
    expect(state.status).toBe('live')
  })

  it('is won at once with single, double and triple in one visit', () => {
    const state = play(config, ['a', 'b'], ['M M M', 'T1 S1 D1'])
    expect(state.winner).toBe(1)
  })

  it('goes on after a tie, and the extra rounds are not part of the result', () => {
    const tie = play(config, ['a', 'b'], repeat(14, 'M M M'))
    expect(tie.status).toBe('live')
    expect(nextTarget(config, tie, [])).toBe('S8')
    const won = play(config, ['a', 'b'], [...repeat(14, 'M M M'), 'S8 M M', 'M M M'])
    expect(won.winner).toBe(0)
    expect(won.sides[0].points).toBe(8)
    expect(bestResult(config, [{ members: ['a'] }, { members: ['b'] }], won, 0)).toBe(0)
  })
})

it('High Score counts everything, also as a sum', () => {
  const config: GameConfig = { mode: 'highscore', rounds: 1, format: once }
  const state = replay(config, [{ members: ['a'] }, { members: ['b'] }], [
    { id: '1', type: 'visit', payload: { participant: 'a', kind: 'total', total: 100 } },
    { id: '2', type: 'visit', payload: { participant: 'b', kind: 'darts', darts: ['T20', 'S20', 'DB'] } },
  ])
  expect(points(state)).toEqual([100, 130])
  expect(state.winner).toBe(1)
})

it('Halve-It halves without a hit and rounds up', () => {
  const config: GameConfig = { mode: 'halveit', format: once }
  // 40, then 15s, missed 16s, any double, missed 17s
  const state = play(config, ['a'], ['S15 M M', 'M M M', 'D7 M M', 'M M M'])
  expect(state.visits.map((v) => v.after)).toEqual([55, 28, 42, 21])
  expect(state.visits.map((v) => v.bust)).toEqual([false, true, false, true])
})

it('Baseball counts runs, not points', () => {
  const state = play({ mode: 'baseball', format: once }, ['a'], ['S1 D1 T1', 'T3 T2 M'])
  expect(points(state)).toEqual([9])
})

describe('Around the Clock', () => {
  const clock = (hit: 'any' | 'double' | 'triple'): GameConfig => ({ mode: 'clock', hit, format: once })

  it('moves on with every hit and ends with bull', () => {
    const all = ['S1 D2 T3', 'S4 S5 S6', 'S7 S8 S9', 'S10 S11 S12', 'S13 S14 S15', 'S16 S17 S18', 'S19 S20 SB']
    const state = play(clock('any'), ['a'], all)
    expect(state.status).toBe('finished')
    expect(bestResult(clock('any'), [{ members: ['a'] }], state, 0)).toBe(21)
  })

  it('counts doubles only where that is agreed', () => {
    expect(points(play(clock('double'), ['a'], ['S1 D1 T2']))).toEqual([1])
  })
})

describe('Killer', () => {
  const config: GameConfig = { mode: 'killer', lives: 1, numbers: [5, 6, 7], format: once }

  it('needs the own double before the others can lose lives', () => {
    const state = play(config, ['a', 'b', 'c'], ['D6 D5 S6'])
    expect(points(state)).toEqual([1, 1, 1])
    expect(state.sides.map((s) => s.opened)).toEqual([true, false, false])
  })

  it('skips who is out, and the last one wins', () => {
    const out = play(config, ['a', 'b', 'c'], ['D5 D6 M'])
    expect(points(out)).toEqual([1, 0, 1])
    expect(out.throwerSide).toBe(2)
    expect(play(config, ['a', 'b', 'c'], ['D5 D6 M', 'M M M', 'D7']).winner).toBe(0)
  })

  it('takes an own life from a killer who hits the own double again', () => {
    expect(points(play({ ...config, lives: 3 }, ['a', 'b', 'c'], ['D5 D5 M']))).toEqual([2, 3, 3])
  })

  it('needs a number for every side', () => {
    expect(code(() => replay({ ...config, numbers: [5, 6] }, [{ members: ['a'] }, { members: ['b'] }, { members: ['c'] }], []))).toBe('invalid_config')
  })
})

describe('Training programs', () => {
  it("Bob's 27 adds hits, takes away once for a miss and ends at 0", () => {
    const config: GameConfig = { mode: 'bobs27', format: once }
    expect(points(play(config, ['a'], ['D1 D1 M', 'M M M', 'D3 M M']))).toEqual([33])
    const lost = play(config, ['a'], repeat(5, 'M M M'))
    // 27 - 2 - 4 - 6 - 8 = 7, and 10 more is too much.
    expect(lost.status).toBe('finished')
    expect(points(lost)).toEqual([0])
  })

  it('JDC gives a bonus for a Shanghai and 50 for every double', () => {
    const config: GameConfig = { mode: 'jdc', format: once }
    expect(points(play(config, ['a'], ['S10 D10 T10']))).toEqual([160])
    const doubles = play(config, ['a'], [...repeat(6, 'M M M'), 'D1 D2 M'])
    expect(points(doubles)).toEqual([100])
    expect(nextTarget(config, doubles, ['M'])).toBe('D5')
  })

  it('Catch 40 pays more for fewer darts', () => {
    const config: GameConfig = { mode: 'checkout', program: 'catch40', targets: [61, 62, 63], attempts: 3, visits: 2, out: 'double', format: once }
    // 61 with two darts, 62 with four, 63 not at all.
    const state = play(config, ['a'], ['T15 D8', 'T10 M M', 'D16', 'M M M', 'M M M'])
    expect(points(state)).toEqual([4])
    expect(state.status).toBe('finished')
  })

  it('the ladder goes up after a checkout, down otherwise and never below its start', () => {
    const config: GameConfig = { mode: 'checkout', program: 'ladder', targets: [40], attempts: 5, visits: 1, out: 'double', format: once }
    const targets = (visits: string[]) => play(config, ['a'], visits).sides[0].task!.target
    expect(targets(['D20'])).toBe(41)
    expect(targets(['D20', 'M M M'])).toBe(40)
    expect(targets(['D20', 'M M M', 'M M M'])).toBe(40)
    expect(points(play(config, ['a'], ['D20', 'S1 D20', 'M M M']))).toEqual([41])
  })

  it('is for one side only', () => {
    expect(code(() => replay({ mode: 'bobs27', format: once }, [{ members: ['a'] }, { members: ['b'] }], []))).toBe('invalid_sides')
  })
})

describe('Places', () => {
  const config: GameConfig = { mode: 'x01', start: 40, in: 'straight', out: 'double', format: { ...once, places: true } }
  const players = ['a', 'b', 'c']
  const sides = players.map((id) => ({ members: [id] }))
  const places = (state: MatchState) => state.sides.map((s) => s.place)

  it('lets the others play on until one is left', () => {
    const first = play(config, players, ['M M M', 'D20', 'S20 M M'])
    expect(first.status).toBe('live')
    expect(first.winner).toBeNull()
    expect(places(first)).toEqual([null, 1, null])
    // b is done and is skipped.
    const next = play(config, players, ['M M M', 'D20', 'S20 M M', 'M M M'])
    expect(next.thrower).toBe('c')
    const done = play(config, players, ['M M M', 'D20', 'S20 M M', 'M M M', 'D10'])
    expect(done.status).toBe('finished')
    expect(done.winner).toBe(1)
    expect(places(done)).toEqual([3, 1, 2])
    expect(done.legs).toEqual([{ set: 1, leg: 1, starter: 0, winner: 1 }])
    expect(done.sides.map((s) => s.legsTotal)).toEqual([0, 1, 0])
  })

  it('can be ended after the first, and that can be taken back', () => {
    const visit = (id: string, participant: string, darts: DartCode[]) => ({ id, type: 'visit' as const, payload: { participant, kind: 'darts' as const, darts } })
    const events = [visit('1', 'a', ['D20'])]
    const stop = { id: 'x', type: 'stop' as const, payload: {} }
    const ended = replay(config, sides, [...events, stop])
    expect(ended.status).toBe('finished')
    expect(ended.winner).toBe(0)
    expect(places(ended)).toEqual([1, null, null])
    expect(replay(config, sides, [...events, stop, { id: 'y', type: 'undo', payload: {} }]).thrower).toBe('b')
    expect(code(() => replay(config, sides, [stop]))).toBe('invalid_visit')
    expect(code(() => replay(config, sides, [...events, stop, visit('2', 'b', ['D20'])]))).toBe('match_finished')
    expect(code(() => replay(config, sides, [...events, stop, { id: 'z', type: 'amend', payload: { target: 'x', visit: visit('', 'a', ['D20']).payload } }]))).toBe('unknown_target')
  })

  it('is only ended by a proper stop', () => {
    const won = { id: '1', type: 'visit', payload: { participant: 'a', kind: 'darts', darts: ['D20'] } }
    const bad = [
      { id: 'x', type: 'stop', payload: { unexpected: 1 } },
      { id: 'x', type: 'visit', payload: null },
      { id: '1', type: 'stop', payload: {} },
      { id: 'x', type: 'amend', payload: { target: '1', visit: null } },
    ]
    for (const event of bad) {
      expect(code(() => replay(config, sides, [won, event] as unknown as MatchEvent[])), JSON.stringify(event)).toBe('invalid_visit')
    }
  })

  it('needs one leg, three sides and a mode in which everybody finishes alone', () => {
    const setup = (c: GameConfig, n: number) => code(() => replay(c, sides.slice(0, n), []))
    expect(setup(config, 2)).toBe('invalid_config')
    expect(setup({ ...config, format: { ...config.format, legs: 2 } }, 3)).toBe('invalid_config')
    expect(setup({ mode: 'cricket', variant: 'standard', format: config.format }, 3)).toBe('invalid_config')
  })

  it('counts the clock of everybody who got round', () => {
    const clockConfig: GameConfig = { mode: 'clock', hit: 'any', format: config.format }
    const round = ['S1 S2 S3', 'S4 S5 S6', 'S7 S8 S9', 'S10 S11 S12', 'S13 S14 S15', 'S16 S17 S18', 'S19 S20 SB']
    const state = play(clockConfig, players, [...round.flatMap((v, i) => (i === 6 ? [v, 'M M M', v] : [v, v, v]))])
    expect(places(state)).toEqual([1, 3, 2])
    expect([0, 1, 2].map((i) => bestResult(clockConfig, sides, state, i))).toEqual([21, null, 21])
  })
})

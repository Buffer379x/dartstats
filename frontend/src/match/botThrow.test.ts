import { describe, expect, it } from 'vitest'
import type { MatchMeta } from '../api/types'
import { replay, validateSetup, type GameConfig, type MatchEvent, type MatchState } from '../engine'
import { fieldAt, middleOf } from '../ui/board'
import { BOT_AVERAGES, botLevel, botPlayer, undoSteps } from './bots'
import { botVisit } from './botThrow'
import type { LocalMatch } from './localMatch'
import { drawn } from './startMatch'

const once = { type: 'first_to', legs: 1, sets: 1 } as const
const x501: GameConfig = { mode: 'x01', start: 501, in: 'straight', out: 'double', format: once }

const metaOf = (id: string, config: GameConfig, ...members: string[]) =>
  ({ id, config, sides: members.map((m) => ({ name: null, members: [{ id: m, playerId: m, name: m, type: 'guest', consent: 'accepted' }] })) }) as unknown as MatchMeta

/** Bots play a match against each other to the end. */
function play(meta: MatchMeta, levels: number[]): { state: MatchState; events: MatchEvent[] } {
  const sides = meta.sides.map((s) => ({ members: s.members.map((m) => m.id) }))
  const events: MatchEvent[] = []
  let state = replay(meta.config, sides, events)
  while (state.status === 'live') {
    const darts = botVisit(meta, events, state, levels[state.throwerSide!]).map((d) => d.code)
    events.push({ id: String(events.length), type: 'visit', payload: { participant: state.thrower!, kind: 'darts', darts } })
    state = replay(meta.config, sides, events)
    if (events.length > 2000) throw new Error('It never ends')
  }
  return { state, events }
}

describe('the board', () => {
  it('finds the field again that was aimed at', () => {
    for (const code of ['T20', 'S1', 'D6', 'T3', 'S11', 'D5', 'T19', 'DB', 'SB']) expect(fieldAt(middleOf(code))).toBe(code)
    expect(fieldAt([0, 10])).toBe('SB')
    expect(fieldAt([0, 60])).toBe('S20')
    expect(fieldAt([171, 0])).toBe('M')
    // Just left of the wire between 20 and 1, and just right of it.
    expect([0.156, 0.158].map((a) => fieldAt([130 * Math.sin(a), 130 * Math.cos(a)]))).toEqual(['S20', 'S1'])
  })
})

describe('the bot', () => {
  it('reaches the average it is said to have', () => {
    const legs = 100
    BOT_AVERAGES.forEach((expected, i) => {
      let darts = 0
      for (let leg = 0; leg < legs; leg++) {
        const { state } = play(metaOf(`leg ${leg}`, x501, 'bot'), [i + 1])
        darts += state.visits.reduce((sum, v) => sum + v.dartsThrown, 0)
      }
      const average = (3 * 501 * legs) / darts
      expect(Math.abs(average - expected), `strength ${i + 1}: ${average}`).toBeLessThan(expected * 0.08)
    })
  }, 60_000)

  it('varies from visit to visit, but throws the same again when asked again', () => {
    const { state, events } = play(metaOf('one', x501, 'bot'), [5])
    expect(new Set(state.visits.map((v) => v.score)).size).toBeGreaterThan(5)
    expect(play(metaOf('one', x501, 'bot'), [5]).events).toEqual(events)
    expect(play(metaOf('two', x501, 'bot'), [5]).events).not.toEqual(events)
  })

  const games: [string, GameConfig, number][] = [
    ['double in, master out', { mode: 'x01', start: 301, in: 'double', out: 'master', format: { ...once, legs: 2 } }, 2],
    ['straight out', { mode: 'x01', start: 101, in: 'master', out: 'straight', format: once }, 2],
    ['places', { mode: 'x01', start: 101, in: 'straight', out: 'double', format: { ...once, places: true } }, 4],
    ['cricket', { mode: 'cricket', variant: 'standard', format: { ...once, legs: 2 } }, 2],
    ['cut-throat', { mode: 'cricket', variant: 'cutthroat', format: once }, 3],
    ['no score', { mode: 'cricket', variant: 'noscore', format: once }, 2],
    ['shanghai', { mode: 'shanghai', rounds: 20, format: once }, 2],
    ['high score', { mode: 'highscore', rounds: 10, format: once }, 2],
    ['halve it', { mode: 'halveit', format: once }, 3],
    ['baseball', { mode: 'baseball', format: once }, 2],
    ['clock', { mode: 'clock', hit: 'any', format: once }, 2],
    ['clock with doubles', { mode: 'clock', hit: 'double', format: once }, 2],
    ['clock with triples', { mode: 'clock', hit: 'triple', format: once }, 2],
    ['killer', { mode: 'killer', lives: 3, numbers: [], format: once }, 4],
    ['bobs 27', { mode: 'bobs27', format: once }, 1],
    ['jdc', { mode: 'jdc', format: once }, 1],
    ['targets', { mode: 'targets', targets: ['S20', 'D16', 'SB'], visits: 9, format: once }, 1],
    ['checkouts', { mode: 'checkout', program: 'catch40', targets: Array.from({ length: 40 }, (_, i) => 61 + i), attempts: 40, visits: 2, out: 'double', format: once }, 1],
  ]
  it.each(games)('plays %s to the end by the rules', (name, config, sides) => {
    for (const level of [1, 10]) {
      const names = ['a', 'b', 'c', 'd'].slice(0, sides)
      const meta = metaOf(name, drawn(config, sides), ...names)
      validateSetup(meta.config, names.map((n) => ({ members: [n] })))
      expect(play(meta, names.map(() => level)).state.status).toBe('finished')
    }
  })

  it('can open and finish from a low start', () => {
    for (const [start, inRule] of [[2, 'double'], [4, 'double'], [5, 'master'], [41, 'double'], [50, 'master']] as const) {
      const { state } = play(metaOf(`low ${start}`, { ...x501, start, in: inRule } as GameConfig, 'bot'), [10])
      expect(state.visits.length, `${start} ${inRule}`).toBeLessThan(30)
    }
  })

  it('in cut-throat hands points only to who is ahead', () => {
    const meta = metaOf('cut', { mode: 'cricket', variant: 'cutthroat', format: once }, 'a', 'b', 'bot')
    const visit = (participant: string, ...darts: string[]): MatchEvent => ({ id: crypto.randomUUID(), type: 'visit', payload: { participant, kind: 'darts', darts } })
    // a has closed the 20 and given points to both others. b has more of them than the bot, which has closed the 20 as well.
    const events = [
      visit('a', 'T20', 'T20', 'M'), visit('b', 'M', 'M', 'M'), visit('bot', 'T20', 'T20', 'M'),
      visit('a', 'M', 'M', 'M'), visit('b', 'M', 'M', 'M'),
    ]
    const state = replay(meta.config, meta.sides.map((s) => ({ members: s.members.map((m) => m.id) })), events)
    expect(state.sides.map((s) => s.points)).toEqual([0, 120, 60])
    const darts = botVisit(meta, events, state, 10)
    // It goes on with the 19 on the lower half of the board.
    for (const dart of darts) expect(dart.at[1]).toBeLessThan(0)
  })

  it('wins more often the stronger it is', () => {
    const games: GameConfig[] = [
      { mode: 'cricket', variant: 'standard', format: once },
      { mode: 'cricket', variant: 'cutthroat', format: once },
      { mode: 'clock', hit: 'any', format: once },
      { mode: 'halveit', format: once },
    ]
    for (const config of games) {
      let won = 0
      for (let i = 0; i < 30; i++) won += Number(play(metaOf(`g${i}`, config, 'weak', 'strong'), [3, 8]).state.winner === 1)
      expect(won, JSON.stringify(config)).toBeGreaterThan(24)
    }
  }, 60_000)

  it('only enters fields that count where a dart has a target', () => {
    const { state } = play(metaOf('m', { mode: 'baseball', format: once }, 'a', 'b'), [1, 1])
    for (const v of state.visits) for (const code of v.darts!) if (code !== 'M' && v.round <= 9) expect(code.slice(1)).toBe(String(v.round))
  })
})

describe('taking back', () => {
  const bot = botPlayer(4).id
  const match = (starts: 'person' | 'bot', events: MatchEvent[]) =>
    ({ meta: metaOf('m', x501, ...(starts === 'bot' ? [bot, 'me'] : ['me', bot])), acked: [], outbox: events }) as unknown as LocalMatch
  const visit = (participant: string, id: string): MatchEvent => ({ id, type: 'visit', payload: { participant, kind: 'darts', darts: ['T20', 'S5', 'S1'] } })

  it('goes back to the last visit of a person', () => {
    expect(undoSteps(match('person', []))).toBe(0)
    expect(undoSteps(match('person', [visit('me', '1')]))).toBe(1)
    expect(undoSteps(match('person', [visit('me', '1'), visit(bot, '2')]))).toBe(2)
    expect(undoSteps(match('bot', [visit(bot, '1')]))).toBe(0)
    expect(undoSteps(match('person', [visit('me', '1'), visit(bot, '2'), { id: '3', type: 'stop', payload: {} }]))).toBe(1)
  })

  it('knows bots by their id', () => {
    expect([1, 10].map((n) => botLevel(botPlayer(n).id))).toEqual([1, 10])
    expect(botLevel('b0700000-0000-4000-8000-000000000011')).toBeNull()
    expect(botLevel(crypto.randomUUID())).toBeNull()
  })
})

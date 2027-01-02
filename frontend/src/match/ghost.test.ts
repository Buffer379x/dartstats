import { describe, expect, it } from 'vitest'
import type { Ghost, GhostLeg, GhostRules, GhostVisit } from '../api/types'
import { replay, type GameConfig, type MatchEvent } from '../engine'
import { botLevel, botsIn, GHOST_ID, ghostPlayer, knownBot, undoSteps } from './bots'
import { canHaveGhost, chosenGhost, ghostAverage, ghostOf, ghostRules, ghostVisit, legKeys, nextGhost } from './ghost'
import type { LocalMatch } from './localMatch'

const format = { type: 'first_to', legs: 2, sets: 1 } as const
const x100: GameConfig = { mode: 'x01', start: 100, in: 'straight', out: 'double', format }
const darts = (...codes: string[]): GhostVisit => ({ kind: 'darts', darts: codes })
const leg = (date: string, used: number, ...visits: GhostVisit[]): GhostLeg => ({ date, result: used, darts: used, visits })
const short = leg('2026-12-01', 2, darts('T20', 'D20'))
const long = leg('2026-11-01', 4, { kind: 'total', total: 60 }, { kind: 'total', total: 40, dartsUsed: 1, doubleAttempts: 1 })
const sides = [{ members: ['me'] }, { members: ['ghost'] }]

describe('the ghost', () => {
  it('throws one leg after the other just as it was entered', () => {
    const ghost: Ghost = { kind: 'recent', legs: [long, short] }
    const events: MatchEvent[] = []
    const seen: string[] = []
    for (;;) {
      const state = replay(x100, sides, events)
      if (state.status === 'finished') {
        expect(state.winner).toBe(1)
        break
      }
      const own = state.thrower === 'ghost' ? ghostVisit(x100, ghost, state)! : { visit: darts('S1', 'S1', 'S1'), date: null }
      if (own.date) seen.push(own.date)
      events.push({ id: String(events.length), type: 'visit', payload: { ...own.visit, participant: state.thrower! } })
    }
    expect(seen).toEqual(['2026-11-01', '2026-11-01', '2026-12-01'])
    expect(events[1].payload).toEqual({ kind: 'total', total: 60, participant: 'ghost' })
    // Taken back to the start of the second leg, it throws that one again.
    expect(ghostVisit(x100, ghost, replay(x100, sides, events.slice(0, 4)))).toEqual({ visit: short.visits[0], date: short.date })
  })

  it('hits nothing where nothing is recorded', () => {
    const config: GameConfig = { mode: 'highscore', rounds: 1, format: { ...format, legs: 1 } }
    const ghost: Ghost = { kind: 'best', legs: [{ date: '2026-12-01', result: 60, darts: 3, visits: [{ kind: 'total', total: 60 }] }] }
    const tie: MatchEvent[] = ['me', 'ghost', 'me'].map((participant, i) => ({ id: String(i), type: 'visit', payload: { participant, kind: 'total', total: i < 2 ? 60 : 1 } }))
    const state = replay(config, sides, tie)
    const { visit, date } = ghostVisit(config, ghost, state)!
    expect([visit, date]).toEqual([darts('M', 'M', 'M'), null])
    expect(replay(config, sides, [...tie, { id: 'x', type: 'visit', payload: { ...visit, participant: 'ghost' } }]).winner).toBe(0)
    // Without its legs, or where one should be there, nothing is made up.
    expect(ghostVisit(config, undefined, state)).toBeNull()
    expect(ghostVisit(x100, { kind: 'best', legs: [{ ...short, visits: [] }] }, replay(x100, sides, tie.slice(0, 1)))).toBeNull()
  })

  it('leaves the rest of a leg to who entered something else for it', () => {
    const own = (participant: string, i: number, visit: GhostVisit): MatchEvent => ({ id: String(i), type: 'visit', payload: { ...visit, participant } })
    const ghost: Ghost = { kind: 'recent', legs: [long, short] }
    const miss = darts('M', 'M', 'M')
    const after = (visit: GhostVisit) => ghostVisit(x100, ghost, replay(x100, sides, [own('me', 0, miss), own('ghost', 1, visit), own('me', 2, miss)]))
    expect(after({ kind: 'total', total: 60 })?.visit).toEqual(long.visits[1])
    expect(after({ kind: 'total', total: 20 })).toBeNull()
    expect(after(darts('T20', 'M', 'M'))).toBeNull()
  })

  it('is found by the rules, whatever the format', () => {
    const rules: GhostRules = {
      config: { out: 'double', in: 'straight', start: 100, mode: 'x01' } as GhostRules['config'],
      kinds: [{ kind: 'random', legs: [1, 0] }, { kind: 'best', legs: [1, 0] }, { kind: 'recent', legs: [0, 1] }],
      legs: [long, short],
      total: 2,
    }
    expect(ghostRules([rules], x100)).toBe(rules)
    expect(ghostRules([rules], { ...x100, out: 'straight' } as GameConfig)).toBeUndefined()
    expect(ghostOf(rules, 'best')).toEqual({ kind: 'best', legs: [short, long] })
    expect(ghostOf(rules, 'months12')?.kind).toBe('random')
    expect(ghostOf(undefined, 'best')).toBeNull()
    expect(ghostAverage(x100, rules.legs)).toBe(100)
    expect(ghostAverage({ mode: 'clock', hit: 'any', format }, rules.legs)).toBe(3)
    expect([x100, { mode: 'cricket', variant: 'noscore', format } as GameConfig].map(canHaveGhost)).toEqual([true, false])
  })

  it('throws chosen legs in their order, without what was only shown with them', () => {
    expect(chosenGhost([{ ...long, against: ['Cleo'] } as GhostLeg, short])).toEqual({ kind: 'chosen', legs: [long, short] })
    // The server may give the fields back in another order.
    const again = { ...long, visits: [{ total: 60, kind: 'total' }, { doubleAttempts: 1, dartsUsed: 1, total: 40, kind: 'total' }] } as GhostLeg
    expect(legKeys([again])).toEqual(legKeys([long]))
    expect(new Set(legKeys([long, short, again])).size).toBe(3)
  })

  it('goes on with its next leg in a rematch, unless it is the best one', () => {
    expect(nextGhost({ kind: 'recent', legs: [long, short] }, 3).legs).toEqual([short, long])
    expect(nextGhost({ kind: 'best', legs: [short, long] }, 3).legs).toEqual([short, long])
  })

  it('is no bot with a strength, and undo takes its visit along', () => {
    expect(botLevel(GHOST_ID)).toBeNull()
    expect(knownBot(GHOST_ID)).toBe(ghostPlayer)
    const member = (id: string, playerId: string) => ({ name: null, members: [{ id, playerId }] })
    const visit = (participant: string, id: string): MatchEvent => ({ id, type: 'visit', payload: { participant, kind: 'total', total: 1 } })
    const match = { meta: { config: x100, sides: [member('me', 'ada'), member('ghost', GHOST_ID)] }, acked: [], outbox: [visit('me', '1'), visit('ghost', '2')] } as unknown as LocalMatch
    expect([...botsIn(match)]).toEqual([['ghost', 'ghost']])
    expect(undoSteps(match)).toBe(2)
  })
})

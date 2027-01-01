import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { ScoreMeta } from '../api/types'
import { replay, type GameConfig, type VisitInput } from '../engine'
import i18n from '../i18n'
import { callsFor, type Call } from './calls'
import { speak, voiceFor } from './voice'

const meta = (config: GameConfig, names = ['Ada', 'Ben']) => ({
  config,
  sides: names.map((name) => ({ name: null, members: [{ id: name, playerId: name, name, type: 'user' as const, consent: 'accepted' as const }] })),
}) as ScoreMeta
const x01 = (start: number, legs = 2): GameConfig => ({ mode: 'x01', start, in: 'straight', out: 'double', format: { type: 'first_to', legs, sets: 1 } })

/** What is called after the last of these visits, for a voice that can say anything. */
const last = (m: ScoreMeta, ...visits: VisitInput[]) => lastOf(m, true, visits)
function lastOf(m: ScoreMeta, names: boolean, visits: VisitInput[]): string[] {
  return callsOf(m, names, visits).map((call) => call.text)
}
function callsOf(m: ScoreMeta, names: boolean, visits: VisitInput[]): Call[] {
  const events = visits.map((payload, i) => ({ id: String(i), type: 'visit' as const, payload }))
  const sides = m.sides.map((s) => ({ members: s.members.map((p) => p.id) }))
  return callsFor(m, replay(m.config, sides, events.slice(0, -1)), replay(m.config, sides, events), names)
}
const sum = (participant: string, total: number): VisitInput => ({ participant, kind: 'total', total })
const darts = (participant: string, ...codes: string[]): VisitInput => ({ participant, kind: 'darts', darts: codes })

beforeAll(() => void i18n.changeLanguage('de'))

describe('the caller', () => {
  it('says the score and what the next one needs', () => {
    expect(last(meta(x01(301)), sum('Ada', 180))).toEqual(['180'])
    expect(last(meta(x01(301)), sum('Ada', 180), sum('Ben', 0))).toEqual(['Kein Treffer', 'Ada braucht 121'])
    // Nobody finishes 169 with three darts.
    expect(last(meta(x01(301)), sum('Ada', 132), sum('Ben', 60))).toEqual(['60'])
  })

  it('announces busts, legs and the match', () => {
    const game = meta(x01(101))
    expect(last(game, sum('Ada', 61), sum('Ben', 1), darts('Ada', 'T20'))).toEqual(['Bust', 'Ben braucht 100'])
    expect(last(game, sum('Ada', 61), sum('Ben', 1), darts('Ada', 'D20'))[0]).toBe('Game Shot. Leg 1 geht an Ada')
    expect(last(meta(x01(101, 1)), sum('Ada', 61), sum('Ben', 1), darts('Ada', 'D20'))).toEqual(['Game Shot. Das Match geht an Ada'])
  })

  it('names nobody if that is not wanted', () => {
    const plain = (m: ScoreMeta, ...visits: VisitInput[]) => lastOf(m, false, visits)
    const game = meta(x01(101))
    expect(plain(meta(x01(301)), sum('Ada', 180), sum('Ben', 0))).toEqual(['Kein Treffer', 'Noch 121'])
    expect(plain(game, sum('Ada', 61), sum('Ben', 1), darts('Ada', 'D20'))).toEqual(['Game Shot. Leg 1', 'Noch 101'])
    expect(plain(meta(x01(101, 1)), sum('Ada', 61), sum('Ben', 1), darts('Ada', 'D20'))).toEqual(['Game Shot und das Match'])
    const three = meta({ ...x01(101, 1), format: { type: 'first_to', legs: 1, sets: 1, places: true } }, ['Ada', 'Ben', 'Cem'])
    const placed = plain(three, sum('Ada', 61), sum('Ben', 1), sum('Cem', 1), darts('Ada', 'D20'))
    expect(placed).toEqual(['1. Platz', 'Noch 100'])
    expect(placed.join()).not.toMatch(/Ada|Ben|Cem/)
  })

  it('keeps the name apart from what a recorded voice can say', () => {
    const game = meta(x01(101))
    expect(callsOf(game, true, [sum('Ada', 61), sum('Ben', 1), darts('Ada', 'D20')])).toEqual([
      { text: 'Game Shot. Leg 1 geht an Ada', plain: 'Game Shot. Leg 1', name: 'Ada' },
      { text: 'Ben braucht 101', plain: 'Noch 101', name: 'Ben', nameFirst: true },
    ])
    expect(callsOf(game, false, [sum('Ada', 61), sum('Ben', 1)])).toEqual([{ text: '1', plain: '1' }, { text: 'Noch 40', plain: 'Noch 40' }])
  })

  it('says when a match is ended by hand', () => {
    const game = meta(x01(301))
    const state = replay(game.config, game.sides.map((s) => ({ members: s.members.map((p) => p.id) })), [{ id: '1', type: 'visit', payload: sum('Ada', 60) }])
    expect(callsFor(game, state, { ...state, status: 'finished' })).toMatchObject([{ text: 'Match beendet' }])
    expect(callsFor(game, state, state)).toEqual([])
    // Taken back and entered anew between two looks at the match.
    const other = replay(game.config, game.sides.map((s) => ({ members: s.members.map((p) => p.id) })), [{ id: '2', type: 'visit', payload: sum('Ada', 45) }])
    expect(callsFor(game, state, other)).toMatchObject([{ text: '45' }])
  })

  it('counts marks in cricket', () => {
    const game = meta({ mode: 'cricket', variant: 'standard', format: { type: 'first_to', legs: 1, sets: 1 } } as GameConfig)
    expect(last(game, darts('Ada', 'T20', 'S19', 'M'))).toEqual(['4 Marks'])
  })

  it('tells a new killer from a life lost', () => {
    const game = meta({ mode: 'killer', lives: 3, numbers: [20, 19], format: { type: 'first_to', legs: 1, sets: 1 } } as GameConfig)
    expect(last(game, darts('Ada', 'D20', 'M', 'M'))).toEqual(['Killer'])
    expect(last(game, darts('Ada', 'D20', 'D19', 'D19'))).toEqual(['Killer', '2 Leben'])
    expect(last(game, darts('Ada', 'D20', 'M', 'M'), darts('Ben', 'D20', 'M', 'M'))).toEqual(['Kein Treffer'])
    const visits = [darts('Ada', 'D20', 'M', 'M'), darts('Ben', 'M', 'M', 'M'), darts('Ada', 'D19', 'M', 'M')]
    expect(last(game, ...visits)).toEqual(['1 Leben'])
    // The same when all of them arrive at once.
    const sides = game.sides.map((s) => ({ members: s.members.map((p) => p.id) }))
    const events = visits.map((payload, i) => ({ id: String(i), type: 'visit' as const, payload }))
    expect(callsFor(game, replay(game.config, sides, []), replay(game.config, sides, events)).map((c) => c.text)).toEqual(['1 Leben'])
  })

  it('says the latest visit, not the leg that was won before it', () => {
    const game = meta(x01(101))
    const sides = game.sides.map((s) => ({ members: s.members.map((p) => p.id) }))
    const events = [sum('Ada', 61), sum('Ben', 1), darts('Ada', 'D20'), sum('Ben', 45)].map((payload, i) => ({ id: String(i), type: 'visit' as const, payload }))
    const calls = callsFor(game, replay(game.config, sides, events.slice(0, 2)), replay(game.config, sides, events))
    expect(calls[0].text).toBe('45')
  })

  it('is silent about what is taken back', () => {
    const game = meta(x01(301))
    const sides = game.sides.map((s) => ({ members: s.members.map((p) => p.id) }))
    const visit = { id: '1', type: 'visit' as const, payload: sum('Ada', 60) }
    const thrown = replay(game.config, sides, [visit])
    expect(callsFor(game, thrown, replay(game.config, sides, [visit, { id: '2', type: 'undo', payload: {} }]))).toEqual([])
  })

  it('never uses a voice that needs the internet', () => {
    const said: unknown[] = []
    const voices = [
      { name: 'Google Deutsch', lang: 'de-DE', localService: false, default: true },
      { name: 'Albert', lang: 'en-US', localService: true, default: false },
      { name: 'Daniel', lang: 'en-GB', localService: true, default: false },
    ]
    vi.stubGlobal('speechSynthesis', { getVoices: () => voices, speak: (u: unknown) => said.push(u), cancel: () => {}, speaking: false, pending: false })
    vi.stubGlobal('SpeechSynthesisUtterance', class {
      text: string
      constructor(text: string) { this.text = text }
    })
    expect(voiceFor('de')).toBeNull()
    speak(['180'], 'de')
    expect(said).toEqual([])
    expect(voiceFor('en')?.name).toBe('Daniel')
    speak(['180'], 'en')
    expect(said).toMatchObject([{ text: '180', voice: { name: 'Daniel' } }])
    vi.unstubAllGlobals()
  })
})

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import type { MatchMeta } from '../../api/types'
import { replay, type GameConfig, type MatchEvent } from '../../engine'
import { drawn } from '../../match/startMatch'
import { formatConfigSummary, matchProgress, programKey, sideResult, visitResult } from '../../ui/modes'
import { TargetInput } from './TargetInput'
import { aimsOf, sidesAfter, targetKeys } from './visitLogic'

const once = { type: 'first_to', legs: 1, sets: 1 } as const

const metaOf = (config: GameConfig, ...names: string[]) =>
  ({ config, sides: names.map((id) => ({ name: null, members: [{ id, playerId: id, name: id, type: 'guest', consent: 'accepted' }] })) }) as unknown as MatchMeta

const stateOf = (meta: MatchMeta, events: MatchEvent[]) =>
  replay(meta.config, meta.sides.map((s) => ({ members: s.members.map((m) => m.id) })), events)

const visit = (id: string, participant: string, darts: string[]): MatchEvent => ({
  id, type: 'visit', payload: { participant, kind: 'darts', darts },
})

beforeEach(async () => {
  await i18n.changeLanguage('de')
})

describe('drawn', () => {
  it('gives every side in Killer its own number, and random checkouts their scores', () => {
    const killer = drawn({ mode: 'killer', lives: 3, numbers: [], format: once }, 8)
    expect(killer.mode === 'killer' && new Set(killer.numbers).size).toBe(8)
    const random = drawn({ mode: 'checkout', program: 'random', targets: [], attempts: 20, visits: 3, out: 'double', format: once }, 1)
    if (random.mode !== 'checkout') throw new Error()
    expect(random.targets).toHaveLength(20)
    // Not to be finished with three darts.
    for (const bogey of [159, 162, 163, 165, 166, 168, 169]) expect(random.targets).not.toContain(bogey)
  })
})

describe('sidesAfter', () => {
  it('shows points at once, but no loss before the visit is over', () => {
    const meta = metaOf({ mode: 'halveit', format: once }, 'a', 'b')
    const state = stateOf(meta, [])
    expect(sidesAfter(meta, [], state, ['S15'])?.[0].points).toBe(55)
    expect(sidesAfter(meta, [], state, ['M'])).toBeUndefined()
  })

  it('shows the last hit of a visit that ends early', () => {
    const meta = metaOf({ mode: 'clock', hit: 'any', format: once }, 'a')
    const round = (from: number) => visit(String(from), 'a', [0, 1, 2].map((i) => `S${from + i}`))
    const events = [...[1, 4, 7, 10, 13, 16].map(round), visit('last', 'a', ['S19', 'S20', 'M'])]
    expect(sidesAfter(meta, events, stateOf(meta, events), ['DB'])?.[0].points).toBe(21)
    const duel = metaOf({ mode: 'killer', lives: 1, numbers: [5, 9], format: once }, 'a', 'b')
    expect(sidesAfter(duel, [], stateOf(duel, []), ['D5', 'D9'])?.map((s) => s.points)).toEqual([1, 0])
  })

  it('keeps the points of both when the visit is the last one of the leg', () => {
    const meta = metaOf({ mode: 'highscore', rounds: 1, format: { ...once, legs: 2 } }, 'a', 'b')
    const events = [visit('1', 'a', ['T20', 'M', 'M'])]
    const state = stateOf(meta, events)
    expect(sidesAfter(meta, events, state, ['D20', 'T20'])?.map((s) => s.points)).toEqual([60, 100])
  })
})

describe('targets', () => {
  it('JDC names the doubles that are still to come', () => {
    const config: GameConfig = { mode: 'jdc', format: once }
    const events = Array.from({ length: 6 }, (_, i) => visit(String(i), 'a', ['M', 'M', 'M']))
    const state = stateOf(metaOf(config, 'a'), events)
    expect(aimsOf(config, state, [])).toEqual(['D1', 'D2', 'D3'])
    expect(aimsOf(config, state, ['M'])).toEqual(['D2', 'D3'])
    expect(targetKeys(config, state, ['M']).map((k) => k.code)).toEqual(['D2'])
  })

  it('Killer has no key for somebody who is out', () => {
    const config: GameConfig = { mode: 'killer', lives: 1, numbers: [5, 6, 7], format: once }
    const state = stateOf(metaOf(config, 'a', 'b', 'c'), [visit('1', 'a', ['D5', 'D6', 'M'])])
    expect(targetKeys(config, state, []).map((k) => k.code)).toEqual(['D5', 'D7'])
  })
})

describe('TargetInput', () => {
  it('moves the key on around the clock and ends the visit after three darts', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    const meta = metaOf({ mode: 'clock', hit: 'double', format: once }, 'a')
    render(<TargetInput onBoard={false} onSwitch={vi.fn()} meta={meta} events={[]} state={stateOf(meta, [])} participant="a" canUndo={false} onCommit={onCommit} onUndo={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'D1' }))
    await user.click(screen.getByRole('button', { name: 'D2' }))
    await user.keyboard('0')
    expect(onCommit).toHaveBeenCalledWith({ participant: 'a', kind: 'darts', darts: ['D1', 'D2', 'M'] })
  })
})

describe('texts', () => {
  it('tells rounds instead of legs where there is one leg only', () => {
    const config: GameConfig = { mode: 'shanghai', rounds: 7, format: once }
    expect(formatConfigSummary(config)).toBe('Shanghai, 7 Runden')
    expect(formatConfigSummary({ ...config, format: { ...once, legs: 3 } })).toBe('Shanghai, 7 Runden, First to 3 Legs')
    const meta = metaOf(config, 'a')
    expect(matchProgress(config, stateOf(meta, []))).toBe('Runde 1/7')
  })

  it('shows what a missed visit cost', () => {
    const config: GameConfig = { mode: 'bobs27', format: once }
    const state = stateOf(metaOf(config, 'a'), [visit('1', 'a', ['M', 'M', 'M'])])
    expect(visitResult(config, state.visits[0])).toBe('−2')
  })

  it('counts legs where several are played, points otherwise', () => {
    const side = { setsWon: 0, legsWon: 2, points: 40 }
    const config: GameConfig = { mode: 'baseball', format: once }
    expect(sideResult(config, side, false)).toBe('40')
    expect(sideResult({ ...config, format: { ...once, legs: 3 } }, side, false)).toBe('2')
  })

  it('finds a program again whatever was drawn', () => {
    const config = { mode: 'checkout', program: 'random', attempts: 10, visits: 3, out: 'double' } as const
    expect(programKey({ ...config, targets: [40], format: once } as GameConfig)).toBe(programKey(config as never))
  })
})

import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MatchListItem } from '../api/types'
import { useGameSetup } from '../screens/setup/useGameSetup'
import { fmtDate } from './format'
import { mergeMatchLists, playedAgainst } from './matchHelpers'

const match = (over: Partial<MatchListItem>, ...sides: string[][]): MatchListItem => ({
  id: 'm',
  revision: 1,
  config: { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } },
  context: 'match',
  status: 'live',
  startedAt: '2026-12-01T10:00:00Z',
  finishedAt: null,
  winner: null,
  sides: sides.map((ids) => ({ name: null, members: ids.map((id) => ({ playerId: id, name: id })), setsWon: 0, legsWon: 0, points: 0 })),
  myConsent: null,
  ...over,
})

describe('mergeMatchLists', () => {
  type Copy = [status: 'live' | 'finished', revision: number]
  const statusOf = (local: Copy, server: Copy[], unsynced: string[] = []) => {
    const item = ([status, revision]: Copy) => match({ status, revision })
    const merged = mergeMatchLists([item(local)], server.map(item), new Set(unsynced))
    expect(merged).toHaveLength(1)
    return merged[0].status
  }

  it('believes the server about a match that went on elsewhere', () => expect(statusOf(['live', 3], [['finished', 5]])).toBe('finished'))
  it('believes this device while it holds unsent input', () => expect(statusOf(['finished', 3], [['live', 3]], ['m'])).toBe('finished'))
  it('does not believe a list from before the match ended here', () => expect(statusOf(['finished', 5], [['live', 3]])).toBe('finished'))
  it('sees a match that was reopened elsewhere', () => expect(statusOf(['finished', 5], [['live', 6]])).toBe('live'))
  it('takes the newer one of two server lists', () => expect(statusOf(['live', 2], [['live', 4], ['finished', 5]])).toBe('finished'))
})

it('counts only players of another side as opponents', () => {
  const doubles = match({}, ['me', 'ben'], ['cleo', 'dimitri'])
  expect(playedAgainst(doubles, 'me', 'cleo')).toBe(true)
  expect(playedAgainst(doubles, 'me', 'ben')).toBe(false)
  expect(playedAgainst(doubles, 'eleni', 'ben')).toBe(false)
})

it('never plays best of an even number', () => {
  const { result, rerender } = renderHook(({ sides }) => useGameSetup(undefined, sides, { formatType: 'best_of', legs: 3 }), {
    initialProps: { sides: 3 },
  })
  act(() => result.current.change({ legs: 4 }))
  expect(result.current.config.format).toEqual({ type: 'first_to', legs: 4, sets: 1 })
  rerender({ sides: 2 })
  expect(result.current.config.format).toEqual({ type: 'best_of', legs: 3, sets: 1 })
})

it('plays for places in one leg, with three sides and more', () => {
  const { result, rerender } = renderHook(({ sides }) => useGameSetup(undefined, sides), { initialProps: { sides: 3 } })
  act(() => result.current.change({ places: true }))
  expect(result.current.config.format).toEqual({ type: 'first_to', legs: 1, sets: 1, places: true })
  act(() => result.current.change({ mode: 'clock' }))
  act(() => result.current.change({ mode: '301' }))
  expect(result.current.config.format).toEqual({ type: 'first_to', legs: 1, sets: 1, places: true })
  act(() => result.current.change({ mode: 'cricket' }))
  expect(result.current.config.format.places).toBeUndefined()
  act(() => result.current.change({ mode: '501' }))
  rerender({ sides: 2 })
  expect(result.current.config.format.places).toBeUndefined()
  rerender({ sides: 3 })
  act(() => result.current.change({ legs: 2 }))
  expect(result.current.config.format).toEqual({ type: 'first_to', legs: 2, sets: 1 })
})

it('shows a day as that day in every time zone', () => {
  vi.stubEnv('TZ', 'America/Los_Angeles')
  expect(fmtDate('2026-12-10')).toMatch(/10/)
  vi.unstubAllEnvs()
})

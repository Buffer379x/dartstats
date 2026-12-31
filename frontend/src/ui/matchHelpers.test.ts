import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MatchListItem } from '../api/types'
import { useGameSetup } from '../screens/setup/useGameSetup'
import { fmtDate } from './format'
import { mergeMatchLists, playedAgainst } from './matchHelpers'

const match = (over: Partial<MatchListItem>, ...sides: string[][]): MatchListItem => ({
  id: 'm',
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
  const statusOf = (local: 'live' | 'finished', server: 'live' | 'finished', unsynced: string[] = []) =>
    mergeMatchLists([match({ status: local })], [match({ status: server })], new Set(unsynced))[0].status

  it('believes the server about a match that went on elsewhere', () => expect(statusOf('live', 'finished')).toBe('finished'))
  it('believes this device while it holds unsent input', () => expect(statusOf('live', 'finished', ['m'])).toBe('live'))
  it('does not reopen a match that has just ended here', () => expect(statusOf('finished', 'live')).toBe('finished'))
})

it('counts only players of another side as opponents', () => {
  const doubles = match({}, ['me', 'ben'], ['cleo', 'dimitri'])
  expect(playedAgainst(doubles, 'me', 'cleo')).toBe(true)
  expect(playedAgainst(doubles, 'me', 'ben')).toBe(false)
  expect(playedAgainst(doubles, 'eleni', 'ben')).toBe(false)
})

it('never plays best of an even number', () => {
  const { result, rerender } = renderHook(({ two }) => useGameSetup(undefined, two, { formatType: 'best_of', legs: 3 }), {
    initialProps: { two: false },
  })
  act(() => result.current.change({ legs: 4 }))
  expect(result.current.config.format).toEqual({ type: 'first_to', legs: 4, sets: 1 })
  rerender({ two: true })
  expect(result.current.config.format).toEqual({ type: 'best_of', legs: 3, sets: 1 })
})

it('shows a day as that day in every time zone', () => {
  vi.stubEnv('TZ', 'America/Los_Angeles')
  expect(fmtDate('2026-12-10')).toMatch(/10/)
  vi.unstubAllEnvs()
})

import { QueryClient } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { LastMatch, Me, MatchContext, Player } from '../api/types'
import type { GameConfig } from '../engine'
import { loadAllLocal, newLocalMatch, saveLocal } from '../match/localMatch'
import * as vault from '../offline/vault'
import { forgetPlayed } from './ghosts'
import { emptyLastSetup, lastSetupQuery } from './lastSetup'

const lastMatch = vi.hoisted(() => vi.fn())
vi.mock('../api/endpoints', () => ({ api: { lastMatch } }))

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const config: GameConfig = { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 3, sets: 1 } }
const server: LastMatch = { startedAt: '2026-12-01T10:00:00.000Z', config, sides: [{ name: null, playerIds: ['ada'] }, { name: null, playerIds: ['cleo'] }], remote: false, ghost: null }
const load = async () => (await new QueryClient().fetchQuery(lastSetupQuery)).last
const offline = () => lastMatch.mockRejectedValue(new ApiError(0, 'offline'))

/** Played on this device. `uploaded`: the server has it. */
async function local(opponent: string, startedAt: string, more: { uploaded?: boolean; by?: number; context?: MatchContext; alone?: boolean } = {}) {
  const player = (id: string) => ({ id, name: id, type: 'guest' }) as Player
  const match = newLocalMatch({
    me: { id: more.by ?? 1, name: 'Ada' } as Me, deviceId: 'd', config, context: more.context ?? 'match', newGuests: [],
    sides: ['ada', ...(more.alone ? [] : [opponent])].map((id) => ({ name: null, players: [player(id)] })),
  })
  match.meta.startedAt = startedAt
  if (more.uploaded) match.create = null
  await saveLocal(match)
}
const opponent = async () => (await load())?.sides[1]?.playerIds[0] ?? null

beforeEach(async () => {
  lastMatch.mockReset()
  await vault.wipe()
  await vault.unlock(1, KEY, 60)
})

it('is what the server knows, and nothing if it knows nothing', async () => {
  lastMatch.mockResolvedValue(server)
  await local('dora', '2026-12-31T10:00:00.000Z', { uploaded: true })
  expect(await load()).toEqual(server)
  // Reset on another device. The copy that is still here does not bring it back.
  lastMatch.mockResolvedValue(undefined)
  expect(await load()).toBeNull()
  offline()
  expect(await load()).toBeNull()
  // That one came after the answer, whatever the clocks say.
  await local('eva', '2026-12-30T10:00:00.000Z', { uploaded: true })
  expect(await opponent()).toBe('eva')
})

it('does not miss a match that is uploaded while the server is being asked', async () => {
  await local('new', '2026-12-03T10:00:00.000Z')
  lastMatch.mockImplementation(async () => {
    for (const match of await loadAllLocal()) await saveLocal({ ...match, create: null })
    return server
  })
  expect(await opponent()).toBe('new')
  offline()
  expect(await opponent()).toBe('new')
})

it('is a newer match the server does not have yet, but no exercise and nothing of somebody else', async () => {
  lastMatch.mockResolvedValue(server)
  await local('early', '2026-11-30T10:00:00.000Z')
  await local('', '2026-12-04T10:00:00.000Z', { context: 'training', alone: true })
  await local('foreign', '2026-12-05T10:00:00.000Z', { by: 2 })
  expect(await opponent()).toBe('cleo')
  await local('new', '2026-12-03T10:00:00.000Z')
  expect(await opponent()).toBe('new')
})

it('is emptied after its time, and still knows what is played afterwards', async () => {
  await local('cleo', server.startedAt, { uploaded: true })
  lastMatch.mockResolvedValue(server)
  await load()
  emptyLastSetup()
  offline()
  await vi.waitFor(async () => expect(await opponent()).toBeNull())
  // Uploaded while there was a connection, over without one.
  await local('eva', '2026-12-02T10:00:00.000Z', { uploaded: true })
  expect(await opponent()).toBe('eva')
})

it('is the last known one without a connection, until it is forgotten', async () => {
  offline()
  expect(await load()).toBeNull()
  lastMatch.mockResolvedValue(server)
  await load()
  offline()
  expect(await opponent()).toBe('cleo')
  forgetPlayed(new QueryClient())
  await vi.waitFor(async () => expect(await vault.load('last-match')).toBeNull())
  expect(await load()).toBeNull()
})

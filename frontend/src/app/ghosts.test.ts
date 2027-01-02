import { QueryClient } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { GhostRules } from '../api/types'
import * as vault from '../offline/vault'
import { forgetPlayed, ghostsQuery } from './ghosts'

const ghosts = vi.hoisted(() => vi.fn())
vi.mock('../api/endpoints', () => ({ api: { ghosts } }))

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const OTHER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))
const some = [{ kinds: [], legs: [], total: 0 }] as unknown as GhostRules[]
const load = (queries: QueryClient) => queries.fetchQuery({ ...ghostsQuery, retry: false })
const offline = () => ghosts.mockRejectedValue(new ApiError(0, 'offline'))

beforeEach(async () => {
  await vault.wipe()
  await vault.unlock(1, KEY, 60)
})

it('keeps the legs for later without a connection, until they are forgotten', async () => {
  const queries = new QueryClient()
  ghosts.mockResolvedValue(some)
  await load(queries)
  queries.clear()
  offline()
  expect(await load(queries)).toEqual(some)
  forgetPlayed(queries)
  await vi.waitFor(async () => expect(await vault.load('ghosts')).toBeNull())
  await expect(load(queries)).rejects.toThrow('offline')
})

it('keeps the newer of two answers, whichever comes first', async () => {
  const queries = new QueryClient()
  let first = (_: GhostRules[]) => {}
  ghosts.mockReturnValueOnce(new Promise((resolve) => { first = resolve })).mockResolvedValueOnce([])
  const loading = load(queries)
  await load(new QueryClient())
  first(some)
  await loading
  expect(await vault.load('ghosts')).toEqual([])
})

it('does not keep an answer that comes too late', async () => {
  for (const meanwhile of [
    async (q: QueryClient) => forgetPlayed(q),
    () => vault.unlock(2, OTHER_KEY, 60),
    // Signed out and in again.
    () => vault.wipe().then(() => vault.unlock(1, KEY, 60)),
  ]) {
    await vault.unlock(1, KEY, 60)
    const queries = new QueryClient()
    let answer = (_: GhostRules[]) => {}
    ghosts.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    const loading = load(queries).catch(() => undefined)
    await meanwhile(queries)
    answer(some)
    await loading
    expect(await vault.load('ghosts')).toBeNull()
  }
})

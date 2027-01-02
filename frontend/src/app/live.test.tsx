import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { Me, Session } from '../api/types'
import * as vault from '../offline/vault'
import { SessionProvider, useSession } from './session'
import { reloadQueries } from './useLiveData'

const api = vi.hoisted(() => ({ session: vi.fn(), logout: vi.fn(() => Promise.resolve()) }))
vi.mock('../api/endpoints', () => ({ api }))
vi.mock('./pwaContext', () => ({ usePwaUpdate: () => ({ settleMatch: () => Promise.resolve() }) }))

const of = (id: number, name: string): Session => ({
  user: { id, name, username: name } as Me, offlineKey: btoa(String.fromCharCode(...new Uint8Array(32).fill(id))), sessionLifetimeMinutes: 60,
}) as Session
const nobody = { user: null, offlineKey: null, sessionLifetimeMinutes: 60 } as Session

let session: ReturnType<typeof useSession>
const Probe = () => {
  const now = useSession()
  useEffect(() => {
    session = now
  })
  return null
}
const later = <T,>() => {
  let answer = (_: T) => {}
  return { promise: new Promise<T>((resolve) => (answer = resolve)), answer: (value: T) => answer(value) }
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))

beforeEach(async () => {
  api.session.mockResolvedValue(nobody)
  render(<QueryClientProvider client={new QueryClient()}><SessionProvider><Probe /></SessionProvider></QueryClientProvider>)
  await settle()
  await act(() => session.accept(of(1, 'ada')))
})
afterEach(() => vault.wipe())

it('does not sign in again through an answer from before signing out', async () => {
  const old = later<Session>()
  api.session.mockReturnValueOnce(old.promise)
  session.retry()
  await settle()
  await act(() => session.signOut())
  old.answer(of(1, 'ada'))
  await settle()
  expect(session.state.status).toBe('anonymous')
  expect(vault.owner()).toBeNull()
})

it('takes neither an older answer nor one for somebody else for the account', async () => {
  const old = later<Session>()
  api.session.mockReturnValueOnce(old.promise).mockResolvedValue(of(1, 'ada.new'))
  session.retry()
  await settle()
  act(() => session.setMe(of(1, 'ada.new').user!))
  old.answer(of(1, 'ada'))
  await settle()
  expect(session.state).toMatchObject({ status: 'ready', me: { name: 'ada.new' } })

  await act(() => session.accept(of(2, 'ben')))
  act(() => session.setMe(of(1, 'ada').user!))
  await settle()
  expect(session.state).toMatchObject({ status: 'ready', me: { id: 2, name: 'ben' } })
  expect(await vault.load('me')).toMatchObject({ id: 2 })
})

it('asks again where the first answer may be older than the change, and says when that failed', async () => {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const first = later<string>()
  const load = vi.fn<() => Promise<string>>().mockReturnValueOnce(first.promise).mockResolvedValueOnce('new')
  const stop = new QueryObserver(queries, { queryKey: ['matches'], queryFn: load }).subscribe(() => undefined)
  const reloaded = reloadQueries(queries, ['matches'])
  first.answer('old')
  await reloaded
  expect(queries.getQueryData(['matches'])).toBe('new')

  // What has been loaded since is not loaded again at the beginning.
  await reloadQueries(queries, ['matches'], Date.now() - 60_000)
  expect(load).toHaveBeenCalledTimes(2)

  load.mockRejectedValueOnce(new ApiError(0, 'offline'))
  await expect(reloadQueries(queries, ['matches'])).rejects.toThrow('offline')
  load.mockRejectedValueOnce(new ApiError(404, 'not_found'))
  await reloadQueries(queries, ['matches'])
  stop()
})

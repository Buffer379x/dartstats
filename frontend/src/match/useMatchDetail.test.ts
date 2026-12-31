import { expect, it } from 'vitest'
import { ApiError } from '../api/client'
import type { MatchDetail } from '../api/types'
import type { LocalMatch } from './localMatch'
import { newestDetail } from './useMatchDetail'

const event = (id: string) => ({ id, type: 'undo', payload: {}, createdAt: '' })
const server = (version: number) => ({ id: 'm', version, events: [] }) as unknown as MatchDetail
const local = (version: number, outbox: string[] = [], create: unknown = null) =>
  ({ id: 'm', meta: { id: 'm', version }, acked: [], outbox: outbox.map(event), create }) as unknown as LocalMatch
const status = (code: number) => new ApiError(code, 'x')

it('prefers entries the server does not have yet over a cached answer', () => {
  expect(newestDetail(server(3), local(3, ['e']), null)?.events).toHaveLength(1)
  expect(newestDetail(server(3), local(4), null)?.version).toBe(4)
  expect(newestDetail(server(5), local(3), null)?.version).toBe(5)
})

it('uses the copy on this device without an answer, but not for a deleted match', () => {
  expect(newestDetail(undefined, local(3), null)?.version).toBe(3)
  expect(newestDetail(undefined, local(3), status(500))?.version).toBe(3)
  expect(newestDetail(undefined, local(3), status(404))).toBeNull()
  // Deleted after it had been loaded once.
  expect(newestDetail(server(3), local(3), status(404))).toBeNull()
  expect(newestDetail(undefined, local(0, ['e'], {}), status(404))?.events).toHaveLength(1)
})

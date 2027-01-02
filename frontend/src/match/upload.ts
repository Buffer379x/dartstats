import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { CreateMatchRequest, MatchMeta, StoredEvent } from '../api/types'
import { deviceId } from '../offline/device'
import type { ConflictReason, LocalMatch, OutboxEvent } from './localMatch'

const BATCH = 200

/** Outcome of one step. `change` is applied to the latest local match, not a stale copy. */
export type UploadStep =
  | { type: 'done' }
  | { type: 'progress'; change: (m: LocalMatch) => LocalMatch }
  | { type: 'retry'; error: ApiError }
  | { type: 'conflict'; change: (m: LocalMatch) => LocalMatch }
  /** Somebody else has begun the same rematch: `by`. Whoever has not entered anything yet goes on there. */
  | { type: 'replaced'; by: string; change: (m: LocalMatch) => LocalMatch }

const conflictReason = (error: ApiError): ConflictReason =>
  error.code === 'lease_lost' || error.code === 'version_conflict' ? error.code : 'rejected'

/** The whole request for a match that the server does not know yet. */
export const creation = (create: CreateMatchRequest, { rematchOf, invite }: Pick<LocalMatch, 'rematchOf' | 'invite'>): CreateMatchRequest => ({
  ...create,
  ...(rematchOf ? { rematchOf } : {}),
  ...(invite ? { invite } : {}),
})

function acknowledge(m: LocalMatch, sent: OutboxEvent[], meta: MatchMeta): LocalMatch {
  const ids = new Set(sent.map((e) => e.id))
  const first = m.acked.length
  const stored: StoredEvent[] = sent.map((event, i) => ({ ...event, seq: first + i + 1 }))
  return { ...m, meta, acked: [...m.acked, ...stored], outbox: m.outbox.filter((e) => !ids.has(e.id)) }
}

/**
 * Sends the next pending piece of a match. Safe to repeat at any point: guests,
 * match and events carry client-side ids, so a lost response never books twice.
 */
export async function uploadStep(match: LocalMatch): Promise<UploadStep> {
  try {
    if (match.conflict) return { type: 'done' }
    if (match.create) {
      if (match.guests.length > 0) {
        const guest = match.guests[0]
        await api.createGuest(guest)
        return { type: 'progress', change: (m) => ({ ...m, guests: m.guests.filter((g) => g.id !== guest.id) }) }
      }
      const detail = await api.createMatch(creation(match.create, match))
      const { events: _events, ghost: _ghost, ...meta } = detail
      return { type: 'progress', change: (m) => ({ ...m, meta, create: null }) }
    }
    if (match.outbox.length === 0) return { type: 'done' }
    const sent = match.outbox.slice(0, BATCH)
    const meta = await api.appendEvents(match.id, {
      deviceId: deviceId(),
      leaseEpoch: match.meta.leaseEpoch,
      baseVersion: match.acked.length,
      events: sent,
    })
    return { type: 'progress', change: (m) => acknowledge(m, sent, meta) }
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    // 401 and 419 resolve themselves after signing in again.
    if (error.isTransient || error.status === 401 || error.status === 419) return { type: 'retry', error }
    const refused = error.code === 'validation_failed' || error.code === 'rematch_begun'
    if (match.create && error.code === 'rematch_begun' && error.body?.rematch) {
      return { type: 'replaced', by: error.body.rematch, change: (m) => ({ ...m, rematchOf: undefined }) }
    }
    if (refused && match.create && (match.invite || match.rematchOf || match.create.tournament || match.create.remote)) {
      // A server that was set back to an older version does not know these, or somebody else began the rematch while
      // this device was offline. The match counts more than what it belongs to.
      return {
        type: 'progress',
        change: (m) => {
          if (!m.create) return m
          // The newest first: it may know the others.
          if (m.invite && error.code === 'validation_failed') return { ...m, invite: undefined, meta: { ...m.meta, waiting: false } }
          if (m.rematchOf) return { ...m, rematchOf: undefined }
          const { remote, ...known } = m.create
          if (remote) return { ...m, create: known }
          const { tournament: _tournament, ...create } = known
          return { ...m, create }
        },
      }
    }
    const conflict = { reason: conflictReason(error), code: error.code, server: error.body?.match ?? null }
    return { type: 'conflict', change: (m) => ({ ...m, conflict }) }
  }
}

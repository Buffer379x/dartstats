import { ApiError } from '../api/client'
import type { api } from '../api/endpoints'
import type { AppendEventsRequest, CreateMatchRequest, MatchDetail, StoredEvent } from '../api/types'
import { replay } from '../engine'

/** In-memory server with the append rules of docs/API.md and switchable faults. */
export class FakeServer {
  online = true
  /** The request is processed, but its response never arrives. */
  loseNextResponse = false
  /** Requests are answered only after this. */
  delay: Promise<void> | null = null
  /** New matches are rejected as invalid. */
  refuse = false
  /** As before there were tournaments. */
  older = false
  /** As before everybody could enter their own visits. */
  beforeRemote = false
  /** As before the others were asked. */
  beforeInvitations = false
  /** Everybody who is invited accepts at once. */
  accepts = true
  matches = new Map<string, MatchDetail>()
  guests = new Map<string, string>()
  requests = 0

  private async respond<T>(work: () => T): Promise<T> {
    this.requests++
    await Promise.resolve()
    if (!this.online) throw new ApiError(0, 'offline')
    const result = structuredClone(work())
    await this.delay
    if (this.loseNextResponse) {
      this.loseNextResponse = false
      throw new ApiError(0, 'offline')
    }
    return result
  }

  private find(id: string): MatchDetail {
    const match = this.matches.get(id)
    if (!match) throw new ApiError(404, 'not_found')
    return match
  }

  private fail(status: number, code: string, match: MatchDetail): never {
    throw new ApiError(status, code, { code, message: code, match: structuredClone(match) })
  }

  api: Partial<typeof api> = {
    createGuest: (guest) =>
      this.respond(() => {
        this.guests.set(guest.id, guest.name)
        return { ...guest, userId: null, type: 'guest' as const, isMe: false, canManage: true, archived: false }
      }),
    matchRevisions: (ids) => this.respond(() => Object.fromEntries(ids.flatMap((id) => {
      const match = this.matches.get(id)
      return match ? [[id, match.revision]] : []
    }))),
    match: (id) => this.respond(() => this.find(id)),
    matchChanges: (id, revision, version) =>
      this.respond(() => {
        const { events, ghost: _ghost, ...meta } = this.find(id)
        return meta.revision === revision ? undefined : { meta, events: events.filter((e) => e.seq > version) }
      }),
    createMatch: (body: CreateMatchRequest) =>
      this.respond(() => {
        if (this.refuse) throw new ApiError(422, 'invalid')
        if ((this.older && body.tournament) || (this.beforeRemote && (body.remote || body.rematchOf)) || ((this.beforeRemote || this.beforeInvitations) && body.invite)) throw new ApiError(422, 'validation_failed')
        const known = this.matches.get(body.id)
        if (known) return known
        const before = this.matches.get(body.rematchOf ?? '')
        if (before?.rematch) throw new ApiError(409, 'rematch_begun', { code: 'rematch_begun', message: '', rematch: before.rematch })
        if (before) Object.assign(before, { rematch: body.id, revision: before.revision + 1 })
        const match: MatchDetail = {
          id: body.id, config: body.config, context: body.context, status: 'live', version: 0, revision: 1,
          leaseEpoch: 1, controllerDeviceId: body.deviceId, controllerName: 'Me', createdBy: 1, scorekeepers: [], remote: body.remote ?? false, waiting: body.invite === true && !this.accepts, rematch: null,
          permissions: { score: true, manage: true }, startedAt: body.startedAt, finishedAt: null, winner: null, events: [],
          ghost: body.ghost ?? null, tournament: body.tournament ?? null,
          sides: body.sides.map((s) => ({
            name: s.name,
            members: s.members.map((m) => ({ ...m, name: m.playerId, type: 'user' as const, consent: body.invite && !this.accepts && m.playerId !== 'ada' ? 'pending' as const : 'accepted' as const })),
          })),
        }
        this.matches.set(body.id, match)
        return match
      }),
    setParticipation: (id, consent) =>
      this.respond(() => {
        const match = this.find(id)
        for (const side of match.sides) for (const m of side.members) if (m.consent === 'pending') m.consent = consent
        Object.assign(match, { waiting: false, revision: match.revision + 1, status: consent === 'accepted' ? match.status : 'aborted' })
      }),
    closeMatch: (id, version) =>
      this.respond(() => {
        const match = this.find(id)
        if (match.version === version) Object.assign(match, { closed: true, revision: match.revision + 1 })
      }),
    abortMatch: (id) =>
      this.respond(() => {
        const match = this.find(id)
        return Object.assign(match, { status: 'aborted', waiting: false, revision: match.revision + 1 })
      }),
    appendEvents: (id: string, body: AppendEventsRequest) =>
      this.respond(() => {
        const match = this.find(id)
        const known = new Set(match.events.map((e) => e.id))
        let skipped = 0
        while (skipped < body.events.length && known.has(body.events[skipped].id)) skipped++
        const fresh = body.events.slice(skipped)
        if (fresh.length > 0) {
          if (match.leaseEpoch !== body.leaseEpoch || match.controllerDeviceId !== body.deviceId) this.fail(409, 'lease_lost', match)
          if (body.baseVersion + skipped !== match.version) this.fail(409, 'version_conflict', match)
          const events: StoredEvent[] = [...match.events, ...fresh.map((e, i) => ({ ...e, seq: match.version + i + 1 }))]
          const state = replay(match.config, match.sides.map((s) => ({ members: s.members.map((m) => m.id) })), events)
          Object.assign(match, {
            events, version: events.length, revision: match.revision + 1, status: state.status, winner: state.winner,
          })
        }
        const { events: _events, ghost: _ghost, ...meta } = match
        return meta
      }),
    claimMatch: (id, device, expected = {}) =>
      this.respond(() => {
        const match = this.find(id)
        if (this.beforeRemote && Object.keys(expected).length > 0) throw new ApiError(422, 'validation_failed')
        if ((expected.version ?? match.version) !== match.version) this.fail(409, 'version_conflict', match)
        if ((expected.leaseEpoch ?? match.leaseEpoch) !== match.leaseEpoch) this.fail(409, 'lease_lost', match)
        match.leaseEpoch++
        match.revision++
        match.controllerDeviceId = device
        return match
      }),
  }
}

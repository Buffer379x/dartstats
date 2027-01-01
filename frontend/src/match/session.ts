import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { MatchChanges, MatchMeta, Me } from '../api/types'
import type { MatchState, VisitInput } from '../engine'
import { movesGhost } from './ghost'
import { botsIn } from './bots'
import { deviceId } from '../offline/device'
import * as vault from '../offline/vault'
import { dropCopy } from './background'
import {
  eventsOf, fromDetail, isUnsynced, loadLocal, removeLocal, saveLocal, stateOf, type LocalMatch, type OutboxEvent,
} from './localMatch'
import { lockMatch } from './lock'
import { uploadStep } from './upload'

export type SyncStatus = 'synced' | 'pending' | 'offline' | 'conflict'

export interface MatchView {
  phase: 'loading' | 'ready' | 'missing' | 'error'
  match: LocalMatch | null
  state: MatchState | null
  sync: SyncStatus
  /** This device may enter scores right now. */
  canScore: boolean
  /** Who is to throw in a match where everybody enters their own visits. null in all others and when nobody is. */
  turn: 'own' | 'other' | null
  /** The user may take over scoring from another device. */
  canClaim: boolean
  /** Same match is being scored in another tab of this browser. */
  otherTab: boolean
  /** The last input could not be stored on this device and exists only in memory. */
  storageFailed: boolean
}

const POLL_FAST = 2_000
const POLL_SLOW = 5_000
const SLOW_AFTER = 60_000
const RETRY_MIN = 2_000
const RETRY_MAX = 60_000

/** See movesGhost. */
export class GhostMovedError extends Error {
  readonly code = 'ghost_moved'
}

/**
 * One open match. Input is applied locally first, stored encrypted, then sent.
 * Devices without the lease follow by polling. React reads it through
 * subscribe/getView (see useMatch).
 */
export class MatchSession {
  readonly id: string
  private match: LocalMatch | null = null
  private view: MatchView = {
    phase: 'loading', match: null, state: null, sync: 'synced', canScore: false, turn: null, canClaim: false, otherTab: false,
    storageFailed: false,
  }
  private readonly listeners = new Set<() => void>()
  private writing: Promise<void> = Promise.resolve()
  private syncing: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private retryDelay = RETRY_MIN
  private offline = false
  private lastChange = Date.now()
  private stopped = true
  /** Whose match this is. An answer may arrive after somebody else has signed in. */
  private owner: number | null = null
  private hasTabLock = false
  private releaseTab: (() => void) | null = null
  /** Set here and possibly newer than what an answer still under way knows. */
  private scorekeepers: { ids: number[]; revision: number } | null = null

  /** Own turns this device has taken over, by the number of events. Once each, so that it can be taken back. */
  private claimed = -1
  /** The turn of somebody else that is entered here on request, by the number of events. */
  private forOthers = -1
  private readonly me: Pick<Me, 'id' | 'playerId'> | null

  constructor(id: string, me: Pick<Me, 'id' | 'playerId'> | null = null) {
    this.id = id
    this.me = me
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getView = (): MatchView => this.view

  async start(): Promise<void> {
    this.stopped = false
    this.owner = vault.owner()
    document.addEventListener('visibilitychange', this.wake)
    window.addEventListener('online', this.wake)
    this.lockTab()
    const local = await loadLocal(this.id)
    if (this.stopped) return
    if (local) this.apply(local)
    await this.refresh()
    this.schedule(0)
  }

  stop(): void {
    this.stopped = true
    document.removeEventListener('visibilitychange', this.wake)
    window.removeEventListener('online', this.wake)
    if (this.timer) clearTimeout(this.timer)
    // An answer may still be on its way. The next session of this match has to wait until it is stored.
    const release = this.releaseTab
    this.releaseTab = null
    void Promise.allSettled([this.syncing]).then(() => this.writing).then(() => {
      if (this.stopped) this.hasTabLock = false
      release?.()
    })
  }

  /** Throws EngineError for input that breaks the rules. Nothing is stored then. */
  score(visit: VisitInput): MatchState {
    return this.push({ type: 'visit', payload: visit })
  }

  /** Takes back the last visits, more than one where a bot has thrown since. */
  undo(steps = 1): MatchState {
    let state = this.push({ type: 'undo', payload: {} })
    for (let i = 1; i < steps; i++) state = this.push({ type: 'undo', payload: {} })
    return state
  }

  /** Ends a match in which somebody has won already, without the remaining places. */
  endPlaces(): MatchState {
    return this.push({ type: 'stop', payload: {} })
  }

  amend(target: string, visit: VisitInput): MatchState {
    const event = { type: 'amend' as const, payload: { target, visit } }
    const ghost = this.ghost()
    if (ghost) {
      const match = this.require()
      const after = stateOf({ ...match, outbox: [...match.outbox, { ...event, id: 'try', createdAt: '' }] })
      if (movesGhost(stateOf(match), after, ghost)) throw new GhostMovedError()
    }
    return this.push(event)
  }

  /** The participant that is the ghost. */
  private ghost(): string | undefined {
    return this.match ? [...botsIn(this.match)].find(([, bot]) => bot === 'ghost')?.[0] : undefined
  }

  /** Takes over scoring on this device. Needs a connection. */
  async claim(): Promise<void> {
    const detail = await api.claimMatch(this.id, deviceId())
    const acked = this.match?.acked.length ?? 0
    const unsent = this.match?.outbox ?? []
    // The server may have stored some of it without the answer getting here.
    const news = detail.events.slice(acked)
    const known = news.every((e, i) => e.id === unsent[i]?.id)
    const outbox = known ? unsent.slice(news.length) : unsent
    // Own unsent input survives only if nobody entered anything in the meantime.
    if (outbox.length > 0 && !known) {
      // Never drop input silently: the user has to discard it explicitly.
      const conflict = { reason: 'version_conflict' as const, code: 'version_conflict', server: detail }
      this.apply({ ...this.require(), conflict })
    } else {
      this.apply({ ...fromDetail(detail), outbox })
    }
    await this.persist()
    this.schedule(0)
  }

  /** Enters this turn here although somebody else is to throw: their device may be switched off. */
  async enterForOthers(): Promise<void> {
    await this.flush()
    // The other device may have taken its turn already, which this one learns only from the server.
    try {
      if (!this.require().create) await this.claim()
    } catch (error) {
      if (!(error instanceof ApiError && error.isTransient && this.holdsLease())) throw error
    }
    this.forOthers = this.count()
    this.emit()
  }

  /** Takes the last visits back while somebody else is to throw. false if they have thrown in the meantime. */
  async takeBack(steps: number): Promise<boolean> {
    const last = this.view.state?.visits.at(-1)?.eventId
    await this.enterForOthers()
    if (this.view.state?.visits.at(-1)?.eventId === last && this.view.canScore) {
      this.undo(steps)
      return true
    }
    this.forOthers = -1
    this.emit()
    return false
  }

  private count = (): number => (this.match ? this.match.acked.length + this.match.outbox.length : 0)

  private holdsLease = (): boolean => this.match?.meta.controllerDeviceId === deviceId()

  private turn(): MatchView['turn'] {
    const { match, me } = this
    const thrower = this.view.state?.status === 'live' ? this.view.state.thrower : null
    if (!match?.meta.remote || !me || thrower === null || match.meta.status !== 'live') return null
    const member = match.meta.sides.flatMap((s) => s.members).find((m) => m.id === thrower)!
    // Bots throw on the device that has just been used, and whoever set up the match enters for the guests.
    const own = member.type === 'bot' ? this.holdsLease() : member.type === 'guest' ? match.meta.createdBy === me.id : member.playerId === me.playerId
    return own ? 'own' : 'other'
  }

  /** The own turn comes without asking, unless it is entered on another device of the same account. */
  private async takeTurn(): Promise<void> {
    const match = this.match
    if (!match || !this.view.canClaim || !this.hasTabLock || this.view.turn !== 'own' || match.conflict || isUnsynced(match)) return
    if (match.meta.controllerDeviceId !== null || this.claimed === this.count()) return
    const count = this.count()
    try {
      await this.claim()
      this.claimed = count
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      // Another request is worth it only if it can turn out differently.
      if (error.isTransient) this.offline = true
      else this.claimed = count
      this.emit()
    }
  }

  /** Conflict resolution: drop local input and continue with the server's version. */
  async discardLocal(): Promise<void> {
    if (this.require().create) return this.drop()
    let detail = this.match?.conflict?.server ?? null
    try {
      detail ??= await api.match(this.id)
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return this.drop()
      throw error
    }
    this.apply(fromDetail(detail))
    await this.persist()
    this.schedule(0)
  }

  /** Aborting an unsent match just deletes it. */
  async abort(): Promise<void> {
    // An upload under way may just be creating the match on the server.
    await this.syncing
    if (this.require().create) return this.drop()
    await this.flush()
    const { leaseEpoch } = this.require().meta
    const meta = await api.abortMatch(this.id, { deviceId: deviceId(), leaseEpoch })
    this.apply({ ...this.require(), meta })
    await this.persist()
  }

  /** Resolves when everything entered so far is stored on this device, with false if that failed. */
  settled(): Promise<boolean> {
    return this.writing.then(() => !this.view.storageFailed)
  }

  /** The match exists only here, or no longer on the server. */
  private async drop(): Promise<void> {
    this.match = null
    // Part of the write queue, so that the lock is held until the record is gone.
    this.writing = this.writing.then(() => removeLocal(this.id)).catch(() => undefined)
    this.stop()
    await this.writing
    this.emit({ phase: 'missing', match: null, state: null })
  }

  /** Tries to send everything now. */
  flush(): Promise<void> {
    this.syncing ??= this.upload().finally(() => {
      this.syncing = null
    })
    return this.syncing
  }

  /** Asks again now, also for a match that could not be loaded yet. */
  retry(): void {
    this.retryDelay = RETRY_MIN
    this.schedule(0)
  }

  /** Takes over what was just saved. The rest of the meta data comes with its events in the next poll. */
  setScorekeepers({ scorekeepers, revision }: MatchMeta): void {
    this.scorekeepers = { ids: scorekeepers, revision }
    this.apply(this.require())
    void this.persist()
  }

  private push(event: Pick<OutboxEvent, 'type' | 'payload'>): MatchState {
    const match = this.require()
    if (!this.view.canScore) throw new Error('This device may not score')
    const entry = { ...event, id: crypto.randomUUID(), createdAt: new Date().toISOString() } as OutboxEvent
    const next = { ...match, outbox: [...match.outbox, entry] }
    const state = stateOf(next)
    this.apply(next, state)
    void this.persist()
    this.schedule(0)
    return state
  }

  private require(): LocalMatch {
    if (!this.match) throw new Error('Match is not loaded')
    return this.match
  }

  private apply(next: LocalMatch, state: MatchState = stateOf(next)): void {
    const own = this.scorekeepers
    const match = own && next.meta.revision < own.revision ? { ...next, meta: { ...next.meta, scorekeepers: own.ids } } : next
    this.match = match
    this.lastChange = Date.now()
    this.emit({ phase: 'ready', match, state })
  }

  private emit(change: Partial<MatchView> = {}): void {
    const match = this.match
    const mine = match?.meta.controllerDeviceId === deviceId()
    this.view = { ...this.view, ...change }
    const turn = this.turn()
    const allowed = match !== null && match.meta.permissions.score && match.meta.status !== 'aborted'
    this.view = {
      ...this.view,
      turn,
      canScore: allowed && mine && this.hasTabLock && match.conflict === null && (turn !== 'other' || this.forOthers === this.count()),
      canClaim: allowed && !mine && match.create === null,
      otherTab: allowed && mine && !this.hasTabLock,
      sync: !match ? 'synced'
        : match.conflict ? 'conflict'
          : this.offline ? 'offline'
            : isUnsynced(match) ? 'pending' : 'synced',
    }
    this.listeners.forEach((listener) => listener())
  }

  private persist(): Promise<void> {
    // Always writes the newest state, one write after the other.
    // Tabs that only follow must not write over the input of the scoring tab.
    this.writing = this.writing
      .then(async () => {
        if (!this.match || !this.hasTabLock || vault.takenOver(this.owner)) return
        await saveLocal(this.match)
        if (this.view.storageFailed) this.emit({ storageFailed: false })
      })
      .catch((error) => {
        console.error('Match could not be stored on this device', error)
        this.emit({ storageFailed: true })
      })
    return this.writing
  }

  /** Two tabs share the device id, so only one of them may write. */
  private lockTab(): void {
    void lockMatch(this.id, async () => {
      if (this.stopped) return
      // The previous holder may have written or deleted the match while this one waited.
      const local = await loadLocal(this.id).catch(() => null)
      if (this.stopped) return
      this.hasTabLock = true
      const released = new Promise<void>((resolve) => {
        this.releaseTab = resolve
      })
      if (local && (!this.match || isUnsynced(local) || local.acked.length >= this.match.acked.length)) {
        this.apply(local)
      } else if (!local && this.match && isUnsynced(this.match)) {
        const neverSent = this.match.create !== null
        this.match = null
        if (neverSent) {
          // The server never knew this match, so there is nothing left to ask for.
          this.stop()
          this.emit({ phase: 'missing', match: null, state: null })
        } else {
          this.schedule(0)
        }
      } else {
        this.emit()
        void this.persist()
      }
      // The first sync may have run without the lock and sent nothing.
      if (this.match) this.schedule(0)
      await released
    })
  }

  private wake = (): void => {
    if (document.visibilityState === 'visible') {
      this.retryDelay = RETRY_MIN
      this.schedule(0)
    }
  }

  private schedule(delay: number): void {
    if (this.stopped) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.tick(), delay)
  }

  private async tick(): Promise<void> {
    if (this.stopped) return
    const match = this.match
    if (match && isUnsynced(match) && !match.conflict) {
      await this.flush()
    } else if (document.visibilityState === 'visible') {
      await this.refresh()
      await this.takeTurn()
    } else {
      return // wake() continues
    }
    const now = this.match
    if (this.offline) {
      this.schedule(this.retryDelay)
      this.retryDelay = Math.min(this.retryDelay * 2, RETRY_MAX)
    } else if (!now || now.conflict || now.meta.status === 'aborted') {
      return
    } else if (now.meta.status === 'finished') {
      // The end can be taken back on the scoring device. Those who watch have to see that.
      if (now.meta.controllerDeviceId !== deviceId() || this.view.otherTab) this.schedule(POLL_SLOW)
    } else if (this.holdsLease() && !this.view.otherTab && (!now.meta.remote || isUnsynced(now))) {
      // The scoring device only has to notice a takeover.
      this.schedule(isUnsynced(now) ? 0 : 15_000)
    } else {
      this.schedule(Date.now() - this.lastChange > SLOW_AFTER ? POLL_SLOW : POLL_FAST)
    }
  }

  private async upload(): Promise<void> {
    for (;;) {
      const match = this.match
      if (!match || !this.hasTabLock || vault.takenOver(this.owner)) return
      const step = await uploadStep(match)
      if (step.type === 'done') return
      if (step.type === 'retry') {
        this.offline = true
        this.emit()
        return
      }
      this.offline = false
      this.retryDelay = RETRY_MIN
      this.apply(step.change(this.require()))
      await this.persist()
      if (step.type === 'conflict' || this.stopped) return
    }
  }

  private async refresh(): Promise<void> {
    const match = this.match
    if (match && (isUnsynced(match) || match.conflict)) return
    try {
      if (!match) {
        const detail = await api.match(this.id)
        // Another request may have been faster, and there may be input on top of it already.
        if (this.stopped || this.match) return
        this.apply(fromDetail(detail))
        await this.persist()
      } else if (match.ghost === undefined && this.ghost()) {
        // Stored by an older version, which did not know what the ghost throws.
        const detail = await api.match(this.id)
        if (this.stopped || this.match !== match) return
        this.apply(fromDetail(detail))
        await this.persist()
      } else {
        const changes = await api.matchChanges(this.id, match.meta.revision, match.acked.length)
        // Input may have been added while waiting; the upload sorts that out.
        if (this.stopped) return
        if (changes && this.match === match) await this.merge(match, changes)
      }
      this.offline = false
      this.retryDelay = RETRY_MIN
      this.emit()
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      if (error.status === 404) {
        // Input may have been added while waiting. Uploading it fails, and the user decides about it.
        if (this.stopped || (this.match && isUnsynced(this.match))) return
        if (this.hasTabLock) return this.drop()
        // Another tab may have stored input this one does not know.
        this.match = null
        this.stop()
        this.emit({ phase: 'missing', match: null, state: null })
        await dropCopy(this.id)
      } else if (error.isTransient) {
        this.offline = true
        this.emit(this.match ? {} : { phase: 'error' })
      }
    }
  }

  private async merge(match: LocalMatch, changes: MatchChanges): Promise<void> {
    const acked = [...match.acked, ...changes.events.filter((e) => e.seq > match.acked.length)]
    if (acked.length !== changes.meta.version) {
      const detail = await api.match(this.id)
      if (this.stopped || this.match !== match) return
      this.apply(fromDetail(detail))
    } else {
      this.apply({ ...match, meta: changes.meta, acked })
    }
    await this.persist()
  }

  /** For tests and diagnostics. */
  get events() {
    return this.match ? eventsOf(this.match) : []
  }
}

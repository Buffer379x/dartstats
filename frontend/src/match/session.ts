import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { MatchChanges } from '../api/types'
import type { MatchState, VisitInput } from '../engine'
import { deviceId } from '../offline/device'
import {
  eventsOf, fromDetail, isUnsynced, loadLocal, removeLocal, saveLocal, stateOf, type LocalMatch, type OutboxEvent,
} from './localMatch'
import { uploadStep } from './upload'

export type SyncStatus = 'synced' | 'pending' | 'offline' | 'conflict'

export interface MatchView {
  phase: 'loading' | 'ready' | 'missing' | 'error'
  match: LocalMatch | null
  state: MatchState | null
  sync: SyncStatus
  /** This device may enter scores right now. */
  canScore: boolean
  /** The user may take over scoring from another device. */
  canClaim: boolean
  /** Same match is being scored in another tab of this browser. */
  otherTab: boolean
}

const POLL_FAST = 2_000
const POLL_SLOW = 5_000
const SLOW_AFTER = 60_000
const RETRY_MIN = 2_000
const RETRY_MAX = 60_000

/**
 * One open match. Input is applied locally first, stored encrypted, then sent.
 * Devices without the lease follow by polling. React reads it through
 * subscribe/getView (see useMatch).
 */
export class MatchSession {
  readonly id: string
  private match: LocalMatch | null = null
  private view: MatchView = {
    phase: 'loading', match: null, state: null, sync: 'synced', canScore: false, canClaim: false, otherTab: false,
  }
  private readonly listeners = new Set<() => void>()
  private writing: Promise<void> = Promise.resolve()
  private syncing: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private retryDelay = RETRY_MIN
  private offline = false
  private lastChange = Date.now()
  private stopped = true
  private hasTabLock = false
  private releaseTab: (() => void) | null = null

  constructor(id: string) {
    this.id = id
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getView = (): MatchView => this.view

  async start(): Promise<void> {
    this.stopped = false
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
    this.releaseTab?.()
    this.releaseTab = null
    this.hasTabLock = false
  }

  /** Throws EngineError for input that breaks the rules. Nothing is stored then. */
  score(visit: VisitInput): MatchState {
    return this.push({ type: 'visit', payload: visit })
  }

  undo(): MatchState {
    return this.push({ type: 'undo', payload: {} })
  }

  amend(target: string, visit: VisitInput): MatchState {
    return this.push({ type: 'amend', payload: { target, visit } })
  }

  /** Takes over scoring on this device. Needs a connection. */
  async claim(): Promise<void> {
    const detail = await api.claimMatch(this.id, deviceId())
    const outbox = this.match?.outbox ?? []
    // Own unsent input survives only if nobody entered anything in the meantime.
    const keep = outbox.length > 0 && detail.version === (this.match?.acked.length ?? 0)
    const next = fromDetail(detail)
    this.apply(keep ? { ...next, outbox } : next)
    await this.persist()
    this.schedule(0)
  }

  /** Conflict resolution: drop local input and continue with the server's version. */
  async discardLocal(): Promise<void> {
    const detail = this.match?.conflict?.server ?? (await api.match(this.id))
    this.apply(fromDetail(detail))
    await this.persist()
    this.schedule(0)
  }

  /** Aborting an unsent match just deletes it. */
  async abort(): Promise<void> {
    const match = this.require()
    if (match.create) {
      this.stop()
      await this.writing
      await removeLocal(this.id)
      return
    }
    await this.flush()
    const meta = await api.abortMatch(this.id, { deviceId: deviceId(), leaseEpoch: match.meta.leaseEpoch })
    this.apply({ ...this.require(), meta })
    await this.persist()
  }

  /** Resolves when everything entered so far is stored on this device. */
  settled(): Promise<void> {
    return this.writing
  }

  /** Tries to send everything now. */
  flush(): Promise<void> {
    this.syncing ??= this.upload().finally(() => {
      this.syncing = null
    })
    return this.syncing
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

  private apply(match: LocalMatch, state: MatchState = stateOf(match)): void {
    this.match = match
    this.lastChange = Date.now()
    this.emit({ phase: 'ready', match, state })
  }

  private emit(change: Partial<MatchView> = {}): void {
    const match = this.match
    const mine = match?.meta.controllerDeviceId === deviceId()
    const allowed = match !== null && match.meta.permissions.score && match.meta.status !== 'aborted'
    this.view = {
      ...this.view,
      ...change,
      canScore: allowed && mine && this.hasTabLock && match.conflict === null,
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
    this.writing = this.writing.then(() => (this.match ? saveLocal(this.match) : undefined)).catch((error) => {
      console.error('Match could not be stored on this device', error)
    })
    return this.writing
  }

  /** Two tabs share the device id, so only one of them may write. */
  private lockTab(): void {
    if (!('locks' in navigator)) {
      this.hasTabLock = true
      return
    }
    void navigator.locks.request(`dartstats-match-${this.id}`, () => {
      if (this.stopped) return
      this.hasTabLock = true
      return new Promise<void>((resolve) => {
        this.releaseTab = resolve
        // The other tab may have written while this one waited.
        void loadLocal(this.id).then((local) => {
          if (local && !this.stopped) this.apply(local)
          else this.emit()
        })
      })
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
    } else {
      return // wake() continues
    }
    const now = this.match
    if (this.offline) {
      this.schedule(this.retryDelay)
      this.retryDelay = Math.min(this.retryDelay * 2, RETRY_MAX)
    } else if (!now || now.conflict || now.meta.status !== 'live') {
      return
    } else if (now.meta.controllerDeviceId === deviceId() && !this.view.otherTab) {
      // The scoring device only has to notice a takeover.
      this.schedule(isUnsynced(now) ? 0 : 15_000)
    } else {
      this.schedule(Date.now() - this.lastChange > SLOW_AFTER ? POLL_SLOW : POLL_FAST)
    }
  }

  private async upload(): Promise<void> {
    for (;;) {
      const match = this.match
      if (!match || !this.hasTabLock) return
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
      if (step.type === 'conflict') return
    }
  }

  private async refresh(): Promise<void> {
    const match = this.match
    if (match && (isUnsynced(match) || match.conflict)) return
    try {
      if (!match) {
        this.apply(fromDetail(await api.match(this.id)))
        await this.persist()
      } else {
        const changes = await api.matchChanges(this.id, match.meta.revision, match.acked.length)
        // Input may have been added while waiting; the upload sorts that out.
        if (changes && this.match === match) await this.merge(match, changes)
      }
      this.offline = false
      this.retryDelay = RETRY_MIN
      this.emit()
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      if (error.status === 404) {
        await removeLocal(this.id)
        this.match = null
        this.stop()
        this.emit({ phase: 'missing', match: null, state: null })
      } else if (error.isTransient) {
        this.offline = true
        this.emit(match ? {} : { phase: 'error' })
      }
    }
  }

  private async merge(match: LocalMatch, changes: MatchChanges): Promise<void> {
    const acked = [...match.acked, ...changes.events.filter((e) => e.seq > match.acked.length)]
    if (acked.length !== changes.meta.version) {
      this.apply(fromDetail(await api.match(this.id)))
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

import { useEffect, useRef } from 'react'
import { useQueryClient, type Query, type QueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Pulse } from '../api/types'
import { refreshCopies } from '../match/background'
import { useSession } from './session'

/** An invitation to a match should be there as soon as it is sent. The question costs the host about 20 ms. */
const POLL_FAST = 1_500
const POLL_SLOW = 5_000
/** Without any change for this long, asking less often is enough. */
const SLOW_AFTER = 600_000
/** After a question without an answer. */
const PAUSE = 15_000

/** What has to be loaded again when a mark has changed. */
const QUERIES: Record<keyof Pulse, string[]> = {
  matches: ['local-matches', 'matches', 'match-detail', 'last-setup'],
  results: ['stats', 'ghosts', 'ghost-legs', 'equipment'],
  players: ['players', 'claims', 'stats', 'admin', 'invitations'],
  tournaments: ['tournaments'],
  account: ['equipment'],
}

const ALL = Object.values(QUERIES).flat()

/**
 * Loads again what is on the screen and marks the rest as old. Throws if that failed for want of a
 * connection, so that it is tried once more.
 */
export async function reloadQueries(queries: QueryClient, keys: readonly string[], older = Infinity): Promise<void> {
  const concerned = (q: Query) => keys.includes(String(q.queryKey[0])) && q.state.dataUpdatedAt < older
  // The answer to a first request still under way would be taken for the new one, although it may be older.
  await Promise.allSettled(queries.getQueryCache().findAll({ predicate: concerned }).map((q) => (q.state.data === undefined ? q.promise : undefined)))
  const old = queries.getQueryCache().findAll({ predicate: concerned })
  await queries.invalidateQueries({ predicate: (q) => old.includes(q), refetchType: 'none' })
  const failed = await Promise.all(old.map((q) =>
    queries.refetchQueries({ predicate: (other) => other === q, type: 'active' }, { throwOnError: true }).then(() => null, (error: unknown) => error)))
  // What the server refuses it will refuse again. The screen says so itself.
  const lost = failed.find((error) => error instanceof ApiError && error.isTransient)
  if (lost) throw lost
}

/**
 * Keeps what is on the screen up to date with what happens on other devices. The host cannot call a
 * device, so the app asks every few seconds whether anything has changed, and only then loads it. It
 * asks at once on the way to another screen and on coming back to the app, and never in the background.
 */
export function useLiveData(enabled: boolean, pathname: string): void {
  const queries = useQueryClient()
  const { retry } = useSession()
  const reload = useRef(retry)
  useEffect(() => {
    reload.current = retry
  }, [retry])
  const marks = useRef<Pulse | null>(null)
  /** Some copies on this device still have to be looked after. */
  const due = useRef(false)
  const askNow = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let running = false
    let again = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastChange = Date.now()
    const aborted = new AbortController()

    const ask = async () => {
      if (stopped || document.visibilityState !== 'visible') return
      if (running) {
        again = true
        return
      }
      running = true
      clearTimeout(timer)
      let wait = 0
      try {
        const asked = Date.now()
        const next = await api.pulse(aborted.signal)
        if (stopped) return
        const before = marks.current
        const changed = (Object.keys(QUERIES) as (keyof Pulse)[]).filter((part) => before?.[part] !== next[part])
        if (changed.length > 0) lastChange = Date.now()
        // First what is on the screen. The copies can take longer, and the lists do not wait for them.
        // At the beginning most of it has just been loaded.
        if (changed.length > 0) await reloadQueries(queries, before ? changed.flatMap((part) => QUERIES[part]) : ALL, before ? Infinity : asked)
        if (stopped) return
        if (before && changed.includes('account')) reload.current()
        marks.current = next
        due.current ||= changed.includes('matches')
        if (due.current) {
          const copies = await refreshCopies()
          // The next one may have found out more in the meantime.
          due.current = copies.due || stopped
          // What is not on the screen must not come back from the cache.
          if (copies.dropped > 0) queries.removeQueries({ type: 'inactive', predicate: (q) => ALL.includes(String(q.queryKey[0])) })
          if (copies.dropped > 0) await reloadQueries(queries, ALL)
          else if (copies.renewed > 0) await reloadQueries(queries, ['local-matches'])
        }
      } catch {
        // Without an answer the marks stay, so the next one still shows the difference. It may be that
        // the server has trouble, or was set back to a version that cannot tell: no need to hurry.
        wait = PAUSE
      } finally {
        running = false
        if (again && !wait) {
          again = false
          void ask()
        } else if (!stopped) {
          timer = setTimeout(() => void ask(), wait || (Date.now() - lastChange > SLOW_AFTER ? POLL_SLOW : POLL_FAST))
        }
      }
    }

    const wake = () => {
      if (document.visibilityState !== 'visible') return
      lastChange = Date.now()
      void ask()
    }
    askNow.current = wake
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    return () => {
      stopped = true
      aborted.abort()
      askNow.current = null
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
    }
  }, [enabled, queries])

  useEffect(() => askNow.current?.(), [pathname, enabled])
}

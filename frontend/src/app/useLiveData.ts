import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../api/endpoints'
import type { Pulse } from '../api/types'
import { refreshCopies } from '../match/background'
import { useSession } from './session'

const POLL_FAST = 5_000
const POLL_SLOW = 15_000
/** Without any change for this long, asking less often is enough. */
const SLOW_AFTER = 120_000

/** What has to be loaded again when a mark has changed. */
const QUERIES: Record<keyof Pulse, string[]> = {
  matches: ['local-matches', 'matches', 'match-detail'],
  results: ['stats', 'ghosts', 'equipment'],
  players: ['players', 'claims', 'stats', 'admin', 'invitations'],
  tournaments: ['tournaments'],
  account: ['equipment'],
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
  const askNow = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let running = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastChange = Date.now()

    const invalidate = (keys: Iterable<string>) => {
      for (const key of new Set(keys)) void queries.invalidateQueries({ queryKey: [key] })
    }

    const ask = async () => {
      if (stopped || running || document.visibilityState !== 'visible') return
      running = true
      clearTimeout(timer)
      try {
        const next = await api.pulse()
        const before = marks.current
        const changed = (Object.keys(QUERIES) as (keyof Pulse)[]).filter((part) => before?.[part] !== next[part])
        if (!stopped && changed.length > 0) {
          lastChange = Date.now()
          if (changed.includes('matches')) {
            const { dropped, renewed } = await refreshCopies()
            // What is not on the screen must not come back from the cache.
            if (dropped > 0) queries.removeQueries({ type: 'inactive' })
            if (dropped > 0) invalidate(Object.values(QUERIES).flat())
            else if (renewed > 0) invalidate(['local-matches'])
          }
          if (stopped) return
          // At the beginning everything has just been loaded.
          if (before) {
            invalidate(changed.flatMap((part) => QUERIES[part]))
            if (changed.includes('account')) reload.current()
          }
        }
        marks.current = next
      } catch {
        // Without an answer the marks stay, so the next one still shows the difference.
      } finally {
        running = false
        if (!stopped) timer = setTimeout(() => void ask(), Date.now() - lastChange > SLOW_AFTER ? POLL_SLOW : POLL_FAST)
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
      askNow.current = null
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
    }
  }, [enabled, queries])

  useEffect(() => askNow.current?.(), [pathname, enabled])
}

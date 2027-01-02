import { useQueryClient } from '@tanstack/react-query'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError, onUnauthenticated, signedIn } from '../api/client'
import { api } from '../api/endpoints'
import type { Me, Session } from '../api/types'
import { countUnsynced, uploadPending } from '../match/background'
import { usePwaUpdate } from './pwaContext'
import * as vault from '../offline/vault'
import { restoreLastSetup } from '../screens/setupStorage'

export type SessionState =
  | { status: 'loading' }
  /** offline: the server could not be reached, so signing in is not possible right now. */
  | { status: 'anonymous'; expired: boolean; offline: boolean }
  | { status: 'ready'; me: Me; offline: boolean }

interface SessionApi {
  state: SessionState
  /** Call with the result of login or register. */
  accept(session: Session): Promise<void>
  setMe(me: Me): void
  /** Number of matches on this device the server does not have yet. Ask before signOut. */
  unsyncedMatches(): Promise<number>
  /** Deletes all data of this user on this device, including unsynced matches. */
  signOut(): Promise<void>
  retry(): void
}

const Context = createContext<SessionApi | null>(null)
/** Tells other tabs which account is signed in now; they share the cookie and the vault. */
const accounts = 'BroadcastChannel' in globalThis ? new BroadcastChannel('dartstats-account') : null

const LOGOUT_PENDING = 'dartstats.logout-pending'

function flag(value?: boolean): boolean {
  try {
    if (value === true) localStorage.setItem(LOGOUT_PENDING, '1')
    if (value === false) localStorage.removeItem(LOGOUT_PENDING)
    return localStorage.getItem(LOGOUT_PENDING) !== null
  } catch {
    return false
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const queries = useQueryClient()
  const { settleMatch } = usePwaUpdate()
  const current = useRef(state)
  useEffect(() => {
    current.current = state
  }, [state])

  /** Counts sign-ins and sign-outs. What was asked for before one of them no longer counts after it. */
  const turn = useRef(0)
  /** Counts what was saved for the account. An answer asked for before may not know it yet. */
  const edits = useRef(0)
  const changing = useRef<Promise<unknown>>(Promise.resolve())
  /** The vault goes from one account to the next in one piece. */
  const inTurn = useCallback(<T,>(change: () => Promise<T>): Promise<T> => {
    const next = changing.current.then(change)
    changing.current = next.catch(() => undefined)
    return next
  }, [])

  const enter = useCallback(async (session: Session) => {
    if (!session.user || !session.offlineKey) {
      const wasSignedIn = (await vault.resume()) !== null
      await vault.lock()
      if (wasSignedIn) accounts?.postMessage(null)
      // Whoever signs in next must not see what was loaded for the account before.
      queries.clear()
      setState({ status: 'anonymous', expired: wasSignedIn, offline: false })
      return
    }
    if (current.current.status === 'ready' && current.current.me.id !== session.user.id) queries.clear()
    await vault.unlock(session.user.id, session.offlineKey, session.sessionLifetimeMinutes)
    await vault.save('cache', 'me', session.user)
    await restoreLastSetup()
    const known = current.current.status === 'ready' ? current.current.me.id : null
    if (known !== session.user.id) accounts?.postMessage(session.user.id)
    setState({ status: 'ready', me: session.user, offline: false })
    void uploadPending().then(({ sent }) => {
      // What was played offline can be the next ghost, and it counts from now on.
      for (const key of ['ghosts', ...(sent > 0 ? ['stats', 'equipment', 'matches', 'local-matches'] : [])]) void queries.invalidateQueries({ queryKey: [key] })
    })
  }, [queries])

  const accept = useCallback((session: Session) => {
    turn.current++
    signedIn()
    // Nobody is left who could be signed out.
    if (session.user) flag(false)
    return inTurn(() => enter(session))
  }, [enter, inTurn])

  const verify = useCallback(async () => {
    const asked = turn.current
    const inTime = (change: () => Promise<void>) => inTurn(async () => {
      if (turn.current === asked) await change()
    })
    try {
      if (flag()) {
        // Signed out while offline: the cookie is still valid and has to go first.
        await api.logout().catch((error: unknown) => {
          if (!(error instanceof ApiError) || error.isTransient) throw error
        })
        flag(false)
      }
      for (;;) {
        const known = edits.current
        const session = await api.session()
        // Something may have been saved while this was waiting for its turn, too.
        let old = false
        await inTime(async () => {
          old = edits.current !== known
          if (!old) await enter(session)
        })
        if (!old) return
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      if (!error.isTransient) {
        // The server was reached and refused, for example a disabled account. No offline access then.
        return inTime(async () => {
          await vault.lock()
          queries.clear()
          setState({ status: 'anonymous', expired: false, offline: false })
        })
      }
      if (turn.current !== asked) return
      if (current.current.status === 'ready') {
        if (vault.expired()) {
          return inTime(async () => {
            await vault.lock()
            queries.clear()
            setState({ status: 'anonymous', expired: true, offline: true })
          })
        }
        setState((s) => (s.status === 'ready' ? { ...s, offline: true } : s))
        return
      }
      return inTime(async () => {
        const userId = flag() ? null : await vault.resume()
        const me = userId === null ? null : await vault.load<Me>('me')
        if (me) await restoreLastSetup()
        setState(me ? { status: 'ready', me, offline: true } : { status: 'anonymous', expired: false, offline: true })
      })
    }
  }, [enter, inTurn, queries])

  const checking = useRef<Promise<void> | null>(null)
  const again = useRef(false)
  /** One at a time, so that no older answer comes after a newer one. */
  const check = useCallback((): Promise<void> => {
    again.current = checking.current !== null
    checking.current ??= (async () => {
      try {
        do {
          again.current = false
          await verify()
        } while (again.current)
      } finally {
        checking.current = null
      }
    })()
    return checking.current
  }, [verify])

  useEffect(() => {
    queueMicrotask(() => void check())
    const online = () => void check()
    window.addEventListener('online', online)
    window.addEventListener('offline', online)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', online)
    }
  }, [check])

  // The browser reports no "online" event when only the server was away.
  const offline = state.status !== 'loading' && state.offline
  useEffect(() => {
    if (!offline) return
    const retry = () => {
      if (document.visibilityState === 'visible') void check()
    }
    const timer = setInterval(retry, 20_000)
    document.addEventListener('visibilitychange', retry)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', retry)
    }
  }, [offline, check])

  // A match can go on offline without any request that would notice the end of the session.
  const ready = state.status === 'ready'
  useEffect(() => {
    if (!ready) return
    const verify = () => {
      if (vault.expired()) void check()
    }
    const timer = setInterval(verify, 60_000)
    document.addEventListener('visibilitychange', verify)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [ready, check])

  useEffect(() => {
    if (!accounts) return
    // Another account, or none: a reload drops the key and everything on the screen.
    const changed = ({ data }: MessageEvent<number | null>) => {
      const now = current.current
      if (now.status === 'loading') {
        // What is under way may still be about the account before.
        turn.current++
        void check()
        return
      }
      if (data === (now.status === 'ready' ? now.me.id : null)) return
      // Take the screens away first: no further input or requests with the other account's cookie.
      const stored = settleMatch()
      setState({ status: 'loading' })
      void stored.finally(() => window.location.reload())
    }
    accounts.addEventListener('message', changed)
    return () => accounts.removeEventListener('message', changed)
  }, [settleMatch, check])

  useEffect(
    () =>
      onUnauthenticated(() => {
        if (current.current.status !== 'ready') return
        turn.current++
        void inTurn(async () => {
          await vault.lock()
          queries.clear()
          setState({ status: 'anonymous', expired: true, offline: false })
        })
      }),
    [inTurn, queries],
  )

  const value = useMemo<SessionApi>(
    () => ({
      state,
      accept,
      setMe(me) {
        edits.current++
        void inTurn(async () => {
          // The answer may come after somebody else has signed in.
          if (vault.owner() !== me.id) return
          setState((s) => (s.status === 'ready' && s.me.id === me.id ? { ...s, me } : s))
          await vault.save('cache', 'me', me).catch(() => undefined)
        })
      },
      unsyncedMatches: countUnsynced,
      async signOut() {
        turn.current++
        flag(true)
        await inTurn(async () => {
          await vault.wipe()
          queries.clear()
          setState({ status: 'anonymous', expired: false, offline: false })
        })
        accounts?.postMessage(null)
        await api.logout().then(
          () => flag(false),
          () => undefined,
        )
      },
      retry: () => void check(),
    }),
    [state, accept, check, inTurn, queries],
  )
  return <Context value={value}>{children}</Context>
}

export function useSession(): SessionApi {
  const value = use(Context)
  if (!value) throw new Error('SessionProvider is missing')
  return value
}

/** For everything behind the sign-in. */
export function useMe(): Me {
  const { state } = useSession()
  if (state.status !== 'ready') throw new Error('Not signed in')
  return state.me
}

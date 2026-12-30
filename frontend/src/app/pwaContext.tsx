import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { applyUpdate, useUpdateAvailable } from './pwa'
import type { MatchSession } from '../match/session'

interface PwaContextValue {
  updateReady: boolean
  triggerUpdate(): Promise<void>
  /** Waits until the open match is stored on this device; false if that failed. */
  settleMatch(): Promise<boolean>
  setVisitInProgress(busy: boolean): void
  registerMatchSession(session: MatchSession | null): void
}

const Context = createContext<PwaContextValue | null>(null)

export function PwaProvider({ children }: { children: ReactNode }) {
  const available = useUpdateAvailable()
  const [visitBusy, setVisitBusy] = useState(false)
  const activeSession = useRef<MatchSession | null>(null)

  const registerMatchSession = useCallback((session: MatchSession | null) => {
    activeSession.current = session
  }, [])

  const settleMatch = useCallback(async () => (await activeSession.current?.settled()) ?? true, [])

  const triggerUpdate = useCallback(async () => {
    // Reloading now would lose input that could not be stored. The match screen says so.
    if (await settleMatch()) await applyUpdate()
  }, [settleMatch])

  const value = useMemo<PwaContextValue>(
    () => ({
      updateReady: available && !visitBusy,
      triggerUpdate,
      settleMatch,
      setVisitInProgress: setVisitBusy,
      registerMatchSession,
    }),
    [available, visitBusy, triggerUpdate, settleMatch, registerMatchSession],
  )

  return <Context value={value}>{children}</Context>
}

export function usePwaUpdate(): PwaContextValue {
  const ctx = use(Context)
  if (!ctx) throw new Error('PwaProvider is missing')
  return ctx
}

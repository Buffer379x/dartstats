import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { applyUpdate, useUpdateAvailable } from './pwa'
import type { MatchSession } from '../match/session'

interface PwaContextValue {
  updateReady: boolean
  triggerUpdate(): Promise<void>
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

  const triggerUpdate = useCallback(async () => {
    if (activeSession.current) {
      await activeSession.current.settled()
    }
    await applyUpdate()
  }, [])

  const value = useMemo<PwaContextValue>(
    () => ({
      updateReady: available && !visitBusy,
      triggerUpdate,
      setVisitInProgress: setVisitBusy,
      registerMatchSession,
    }),
    [available, visitBusy, triggerUpdate, registerMatchSession],
  )

  return <Context value={value}>{children}</Context>
}

export function usePwaUpdate(): PwaContextValue {
  const ctx = use(Context)
  if (!ctx) throw new Error('PwaProvider is missing')
  return ctx
}

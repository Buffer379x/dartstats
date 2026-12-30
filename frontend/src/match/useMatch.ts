import { useEffect, useState, useSyncExternalStore } from 'react'
import { MatchSession, type MatchView } from './session'

/** Opens a match while the component is mounted. Remount with key={id} for another match. */
export function useMatch(id: string): { view: MatchView; session: MatchSession } {
  const [session] = useState(() => new MatchSession(id))
  useEffect(() => {
    void session.start()
    return () => session.stop()
  }, [session])
  const view = useSyncExternalStore(session.subscribe, session.getView)
  return { view, session }
}

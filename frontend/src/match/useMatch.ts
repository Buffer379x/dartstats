import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Me } from '../api/types'
import { MatchSession, type MatchView } from './session'

/** Opens a match while the component is mounted. Remount with key={id} for another match. */
export function useMatch(id: string, me: Pick<Me, 'id' | 'playerId'>): { view: MatchView; session: MatchSession } {
  const [session] = useState(() => new MatchSession(id, me))
  useEffect(() => {
    void session.start()
    return () => session.stop()
  }, [session])
  const view = useSyncExternalStore(session.subscribe, session.getView)
  return { view, session }
}

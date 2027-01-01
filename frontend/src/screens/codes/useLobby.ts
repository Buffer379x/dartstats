import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../api/endpoints'

/** The own lobby, from the moment it is asked for. Tells who has come and who has gone. */
export function useLobby(onJoin: (playerId: string) => void, onLeave: (playerId: string) => void) {
  const [wanted, setWanted] = useState(false)
  // Asking for it again returns the one that is open.
  const query = useQuery({
    queryKey: ['own-lobby'],
    queryFn: api.openLobby,
    enabled: wanted,
    refetchInterval: 2_500,
    staleTime: 0,
    gcTime: 0,
  })

  const inside = useRef(new Set<string>())
  const changed = useRef({ onJoin, onLeave })
  useEffect(() => {
    changed.current = { onJoin, onLeave }
  })
  const players = wanted ? query.data?.players : undefined
  useEffect(() => {
    if (!players) return
    const now = new Set(players.map((p) => p.playerId))
    for (const id of inside.current) if (!now.has(id)) changed.current.onLeave(id)
    for (const id of now) if (!inside.current.has(id)) changed.current.onJoin(id)
    inside.current = now
  }, [players])

  return { lobby: wanted ? query.data : undefined, error: query.error, retry: () => void query.refetch(), open: () => setWanted(true) }
}

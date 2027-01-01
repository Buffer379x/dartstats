import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../api/client'
import { api } from '../../api/endpoints'
import type { Lobby } from '../../api/types'

/** The code of the lobby that waits for the match being set up. Survives leaving the screen, not the app. */
const KEY = 'dartstats.lobby'
const FINAL_CHECK_MS = 3_000

export interface Arrivals {
  joined: string[]
  left: string[]
}

const ids = (lobby: Lobby): string[] => lobby.players.map((p) => p.playerId)

/** Who has come and who has gone since. */
export const arrivals = (before: readonly string[], now: readonly string[]): Arrivals => ({
  joined: now.filter((id) => !before.includes(id)),
  left: before.filter((id) => !now.includes(id)),
})

/** The own lobby, from the moment it is asked for. All changes of one answer arrive together. */
export function useLobby(onChange: (change: Arrivals) => void) {
  const queries = useQueryClient()
  const [code, setCode] = useState(() => sessionStorage.getItem(KEY))
  const [failure, setFailure] = useState<unknown>(null)
  const [ended, setEnded] = useState(false)
  const query = useQuery({
    queryKey: ['own-lobby', code],
    queryFn: () => api.lobby(code!),
    enabled: code !== null,
    refetchInterval: 2_500,
    staleTime: 0,
    gcTime: 0,
  })

  const remember = (next: string | null) => {
    if (next === null) sessionStorage.removeItem(KEY)
    else sessionStorage.setItem(KEY, next)
  }

  // Run out, started elsewhere, or opened by whoever was signed in before.
  const over = code !== null && ((query.error instanceof ApiError && query.error.status === 404)
    || (query.data !== undefined && (query.data.started || !query.data.isHost)))
  const lobby = code === null || over ? undefined : query.data
  useEffect(() => {
    if (!over) return
    remember(null)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ends the polling for good
    setCode(null)
    setEnded(true)
  }, [over])

  const inside = useRef<string[]>([])
  const changed = useRef(onChange)
  useEffect(() => {
    changed.current = onChange
  })
  useEffect(() => {
    if (!lobby) return
    const change = arrivals(inside.current, ids(lobby))
    inside.current = ids(lobby)
    if (change.joined.length + change.left.length > 0) changed.current(change)
  }, [lobby])

  const open = async () => {
    setFailure(null)
    if (code !== null && !over) return
    setEnded(false)
    try {
      const opened = await api.openLobby()
      inside.current = []
      queries.setQueryData(['own-lobby', opened.code], opened)
      remember(opened.code)
      setCode(opened.code)
    } catch (error) {
      setFailure(error)
    }
  }

  /** One last look before the match begins: false if somebody has come or gone that nobody here has seen yet. */
  const settled = async (): Promise<boolean> => {
    if (code === null) return true
    // Those on the screen when the button was pressed: meanwhile another answer may arrive.
    const known = lobby ? ids(lobby) : []
    const latest = await api.lobby(code, AbortSignal.timeout(FINAL_CHECK_MS)).catch(() => null)
    if (!latest) return true
    const { joined, left } = arrivals(known, ids(latest))
    queries.setQueryData(['own-lobby', code], latest)
    return joined.length + left.length === 0
  }

  return {
    /** Known before the lobby itself, which may still be on its way. */
    code: code ?? undefined,
    lobby,
    /** The last one ran out or led to a match. */
    ended,
    error: lobby ? null : failure ?? query.error,
    open: () => void open(),
    settled,
    /** The match has taken it along. */
    forget: () => remember(null),
  }
}

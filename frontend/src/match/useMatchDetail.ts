import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { MatchDetail } from '../api/types'
import { eventsOf, isUnsynced, loadAllLocal, type LocalMatch } from './localMatch'

/**
 * The answer of the server may come from the cache and be older than the entries on this device.
 * Without an answer the copy on this device counts, unless the server says the match is gone.
 */
export function newestDetail(server: MatchDetail | undefined, local: LocalMatch | undefined, error: unknown): MatchDetail | null {
  const gone = error instanceof ApiError && [403, 404].includes(error.status)
  if (gone && !local?.create) return null
  if (server && !(local && (isUnsynced(local) || local.meta.version > server.version))) return server
  if (!local) return null
  return { ...local.meta, events: eventsOf(local) as MatchDetail['events'], ghost: local.ghost ?? null }
}

/** A match with all its entries. Matches on this device stay readable without a connection. */
export function useMatchDetail(id: string | null, offline: boolean) {
  const localQuery = useQuery({ queryKey: ['local-matches'], queryFn: loadAllLocal, networkMode: 'always' })
  const query = useQuery({
    queryKey: ['match-detail', id],
    queryFn: () => api.match(id!),
    enabled: Boolean(id) && !offline,
  })
  const detail = useMemo(
    () => newestDetail(query.data, localQuery.data?.find((m) => m.id === id), query.error),
    [query.data, query.error, localQuery.data, id],
  )
  return { query, detail }
}

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api/endpoints'
import type { MatchDetail } from '../api/types'
import { eventsOf, loadAllLocal } from './localMatch'

/** A match with all its entries. Matches on this device stay readable without a connection. */
export function useMatchDetail(id: string | null, offline: boolean) {
  const localQuery = useQuery({ queryKey: ['local-matches'], queryFn: loadAllLocal, networkMode: 'always' })
  const query = useQuery({
    queryKey: ['match-detail', id],
    queryFn: () => api.match(id!),
    enabled: Boolean(id) && !offline,
  })
  const detail = useMemo<MatchDetail | null>(() => {
    if (query.data) return query.data
    // Also when the server does not know the match yet.
    const local = offline || query.isError ? localQuery.data?.find((m) => m.id === id) : undefined
    return local ? { ...local.meta, events: eventsOf(local) as MatchDetail['events'] } : null
  }, [query.data, query.isError, localQuery.data, offline, id])
  return { query, detail }
}

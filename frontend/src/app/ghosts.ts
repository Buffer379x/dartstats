import { useQuery, type QueryClient } from '@tanstack/react-query'
import { api } from '../api/endpoints'
import { forgetLastSetup } from './lastSetup'
import { ownCache } from './ownCache'

const cache = ownCache('ghosts', () => api.ghosts())

/** The own legs to play against, or the last known ones while offline. */
export const ghostsQuery = { queryKey: ['ghosts'], queryFn: async () => (await cache.load()).value, networkMode: 'always' } as const

/** After something was deleted or declined: what is known here may no longer count, without a connection either. */
export function forgetPlayed(queries: QueryClient): void {
  cache.forget()
  queries.removeQueries({ queryKey: ghostsQuery.queryKey })
  queries.removeQueries({ queryKey: ['ghost-legs'] })
  forgetLastSetup(queries)
}

export const useGhosts = () => useQuery(ghostsQuery)

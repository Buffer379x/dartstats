import { useQuery, type QueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { GhostRules } from '../api/types'
import * as vault from '../offline/vault'

const CACHE = 'ghosts'
/** Counts what makes earlier answers worthless, even those still under way. */
let generation = 0
let writing: Promise<void> = Promise.resolve()

/** The own legs to play against, or the last known ones while offline. */
async function loadGhosts(): Promise<GhostRules[]> {
  const owner = vault.owner()
  const asked = generation
  try {
    const ghosts = await api.ghosts()
    if (vault.owner() === owner && generation === asked) {
      writing = vault.save('cache', CACHE, ghosts).catch(() => undefined)
      await writing
    }
    return ghosts
  } catch (error) {
    if (!(error instanceof ApiError) || !error.isTransient) throw error
    const cached = await vault.load<GhostRules[]>(CACHE)
    if (!cached) throw error
    return cached
  }
}

export const ghostsQuery = { queryKey: ['ghosts'], queryFn: loadGhosts, networkMode: 'always' } as const

/** After something was deleted or declined: what is known here may no longer count, without a connection either. */
export function forgetGhosts(queries: QueryClient): void {
  generation++
  queries.removeQueries({ queryKey: ghostsQuery.queryKey })
  const owner = vault.owner()
  void writing.then(() => (vault.owner() === owner ? vault.remove(CACHE) : undefined)).catch(() => undefined)
}

export const useGhosts = () => useQuery(ghostsQuery)

import { useQuery } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { GhostRules } from '../api/types'
import * as vault from '../offline/vault'

const CACHE = 'ghosts'

/** The own legs to play against, or the last known ones while offline. */
async function loadGhosts(): Promise<GhostRules[]> {
  try {
    const ghosts = await api.ghosts()
    await vault.save('cache', CACHE, ghosts)
    return ghosts
  } catch (error) {
    if (!(error instanceof ApiError) || !error.isTransient) throw error
    const cached = await vault.load<GhostRules[]>(CACHE)
    if (!cached) throw error
    return cached
  }
}

export const ghostsQuery = { queryKey: ['ghosts'], queryFn: loadGhosts, networkMode: 'always' } as const

export const useGhosts = () => useQuery(ghostsQuery)

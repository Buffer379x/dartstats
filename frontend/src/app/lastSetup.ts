import { useQuery, type QueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { LastMatch } from '../api/types'
import { loadAllLocal, type LocalMatch } from '../match/localMatch'
import * as vault from '../offline/vault'
import { ownCache } from './ownCache'

/** Nobody waits longer than this for what is only a shortcut. */
const PATIENCE = 3_000

async function ask(): Promise<LastMatch | null> {
  const late = AbortSignal.timeout(PATIENCE)
  try {
    return (await api.lastMatch(late)) ?? null
  } catch (error) {
    throw late.aborted ? new ApiError(0, 'offline') : error
  }
}

const cache = ownCache('last-match', ask)

/** The same choice as in MatchData::lastSetup on the server. */
const counts = ({ meta }: LocalMatch) =>
  meta.createdBy === vault.owner() && !meta.tournament && (meta.context === 'match' || meta.sides.length > 1)

/**
 * What the account has started last, on whatever device. Kept by the server, so that it is the same everywhere
 * and gone once the matches are. A match the server does not have yet counts as well.
 */
async function loadLastSetup(): Promise<LastMatch | null> {
  const { value, cached } = await cache.load().catch((error: unknown) => {
    if (error instanceof ApiError && error.isTransient) return { value: null, cached: true }
    throw error
  })
  // While the server is out of reach also those it did have: they may be newer than its last answer.
  const local = (await loadAllLocal()).filter((m) => (cached || m.create !== null) && counts(m)).map((m): LastMatch => ({
    startedAt: m.meta.startedAt,
    config: m.meta.config,
    sides: m.meta.sides.map((side) => ({ name: side.name, playerIds: side.members.map((member) => member.playerId) })),
    remote: m.meta.remote,
    ghost: m.ghost ?? null,
  }))
  return [value, ...local].reduce((last, next) => (!last || (next && Date.parse(next.startedAt) > Date.parse(last.startedAt)) ? next : last), null)
}

export const lastSetupQuery = { queryKey: ['last-setup'], queryFn: loadLastSetup, networkMode: 'always', retry: false } as const

export function forgetLastSetup(queries: QueryClient): void {
  cache.forget()
  queries.removeQueries({ queryKey: lastSetupQuery.queryKey })
}

export const useLastSetup = () => useQuery(lastSetupQuery)

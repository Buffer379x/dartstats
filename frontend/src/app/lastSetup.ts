import { useEffect, useState } from 'react'
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { LastMatch } from '../api/types'
import { loadAllLocal, type LocalMatch } from '../match/localMatch'
import * as vault from '../offline/vault'
import { ownCache } from './ownCache'
import { useMe } from './session'

/** Nobody waits longer than this for what is only a shortcut. */
const PATIENCE = 3_000
/** How soon to ask again after an answer did not come in time. */
const AGAIN = 15_000

interface Answer {
  last: LastMatch | null
  /** Matches on this device that the server had when it was asked, so it has taken them into account. */
  known: string[]
}

async function ask(): Promise<Answer> {
  const known = (await loadAllLocal()).filter((m) => m.create === null).map((m) => m.id)
  const late = AbortSignal.timeout(PATIENCE)
  try {
    return { known, last: (await api.lastMatch(late)) ?? null }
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
async function loadLastSetup(): Promise<{ last: LastMatch | null; cached: boolean }> {
  // Looked at before asking: what is uploaded in the meantime may be missing in the answer.
  const own = (await loadAllLocal()).filter(counts)
  const { value, cached } = await cache.load().catch((error: unknown) => {
    if (error instanceof ApiError && error.isTransient) return { value: null, cached: true }
    throw error
  })
  // Of the uploaded ones only those its last answer cannot tell of. The others may have been left out of it on purpose.
  const local = own.filter((m) => m.create !== null || (cached && value && !value.known.includes(m.id))).map((m): LastMatch => ({
    startedAt: m.meta.startedAt,
    playedAt: m.meta.finishedAt ?? [...m.acked, ...m.outbox].at(-1)?.createdAt ?? m.meta.startedAt,
    config: m.meta.config,
    sides: m.meta.sides.map((side) => ({ name: side.name, playerIds: side.members.map((member) => member.playerId) })),
    remote: m.meta.remote,
    ghost: m.ghost ?? null,
  }))
  const last = [value?.last ?? null, ...local].reduce((newest, next) => (!newest || (next && Date.parse(next.startedAt) > Date.parse(newest.startedAt)) ? next : newest), null)
  return { last, cached }
}

export const lastSetupQuery = { queryKey: ['last-setup'], queryFn: loadLastSetup, networkMode: 'always', retry: false } as const

export function forgetLastSetup(queries: QueryClient): void {
  cache.forget()
  queries.removeQueries({ queryKey: lastSetupQuery.queryKey })
}

/** Only the line-up. Which matches the server knew is still needed for one that is played without a connection. */
export const emptyLastSetup = () => cache.change((answer) => ({ ...answer, last: null }))

/**
 * What was played last, as long as that is not longer ago than the account wants. After that it is gone, here too.
 * Shown without the server, it may be out of date although there is a connection. So it is asked for again.
 */
export function useRecentSetup(): LastMatch | null {
  const minutes = useMe().settings.lastSetupMinutes ?? 60
  const { data } = useQuery({ ...lastSetupQuery, select: ({ last }) => last, refetchInterval: (query) => (query.state.data?.cached ? AGAIN : false) })
  const [now, setNow] = useState(Date.now)
  const until = data ? Date.parse(data.playedAt ?? data.startedAt) + minutes * 60_000 : null
  useEffect(() => {
    if (until === null) return
    const over = () => {
      setNow(Date.now())
      emptyLastSetup()
    }
    const timer = setTimeout(over, Math.max(0, until - Date.now()))
    return () => clearTimeout(timer)
  }, [until])
  return data && until !== null && now < until ? data : null
}

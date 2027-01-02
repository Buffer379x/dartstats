import { useSyncExternalStore } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import type { MatchListItem } from '../api/types'
import { errorText } from '../ui/format'
import { useToast } from '../ui/Toast'

/** Put off with the cross. They wait on the home screen, until the app is started anew. */
let later: readonly string[] = []
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export type Invitation = MatchListItem & { invitedBy: string }

export const liveMatchesQuery = {
  queryKey: ['matches', 'live'],
  queryFn: ({ signal }: { signal: AbortSignal }) => api.matches({ status: 'live' }, signal),
} as const

/** On their own: among many that are running they would be on a later page. */
const invitationsQuery = {
  queryKey: ['matches', 'invited'],
  queryFn: ({ signal }: { signal: AbortSignal }) => api.matches({ status: 'live', invited: '1' }, signal),
} as const

export const isInvitation = (m: MatchListItem): m is Invitation => m.status === 'live' && typeof m.invitedBy === 'string'

/** Matches in which somebody waits for this account to say yes or no. */
export function useInvitations(enabled: boolean): { open: Invitation[]; putOff: Invitation[] } {
  const put = useSyncExternalStore(subscribe, () => later)
  const { data } = useQuery({ ...invitationsQuery, enabled })
  const all = enabled ? (data?.data ?? []).filter(isInvitation) : []
  return { open: all.filter((m) => !put.includes(m.id)), putOff: all.filter((m) => put.includes(m.id)) }
}

export function putOffInvitation(id: string): void {
  later = [...later, id]
  listeners.forEach((listener) => listener())
}

/** A yes leads straight into the match. */
export function useAnswerInvitation() {
  const queries = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  return useMutation({
    mutationFn: ({ id, yes }: { id: string; yes: boolean }) => api.setParticipation(id, yes ? 'accepted' : 'declined'),
    onSuccess: (_, { id, yes }) => {
      if (yes) void navigate(`/match/${id}`)
    },
    // It may have been withdrawn in the meantime.
    onError: (error) => toast.show(errorText(error), 'danger'),
    onSettled: () => queries.invalidateQueries({ queryKey: ['matches'] }),
  })
}

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Player } from '../api/types'
import { inOrder } from '../match/lock'
import * as vault from '../offline/vault'

const KEY = ['players']
const PENDING = 'pending-guests'

type PendingGuest = { id: string; name: string }

/** One after the other in all tabs: between reading and writing the list somebody could be added to it. */
function changePending(owner: number | null, change: (list: PendingGuest[]) => PendingGuest[]): Promise<void> {
  return inOrder(PENDING, async () => {
    if (vault.owner() !== owner) return
    const list = (await vault.load<PendingGuest[]>(PENDING)) ?? []
    if (vault.owner() === owner) await vault.save('cache', PENDING, change(list))
  })
}

const toPlayer = (g: PendingGuest): Player => ({
  id: g.id, name: g.name, userId: null, type: 'guest', isMe: false, canManage: true, archived: false,
})

/** Server list, or the last known one while offline, plus guests created offline. */
async function loadPlayers(signal?: AbortSignal): Promise<Player[]> {
  const owner = vault.owner()
  let players: Player[]
  let pending = (await vault.load<PendingGuest[]>(PENDING)) ?? []
  try {
    players = await api.players()
    for (const guest of pending) {
      if (players.some((p) => p.id === guest.id)) continue
      // Whoever has signed in since must not get the guests of the account before.
      if (vault.owner() !== owner) return players
      const player = await api.createGuest(guest)
      // It may have been merged into somebody who is on the list already.
      if (!players.some((p) => p.id === player.id)) players.push(player)
    }
    const sent = new Set(pending.map((g) => g.id))
    // Another one may have been added in the meantime.
    if (sent.size > 0) await changePending(owner, (list) => list.filter((g) => !sent.has(g.id)))
    pending = []
    // After it was called off there is a newer list.
    if (vault.owner() === owner && !signal?.aborted) await vault.save('cache', 'players', players)
  } catch (error) {
    if (!(error instanceof ApiError) || !error.isTransient) throw error
    const cached = await vault.load<Player[]>('players')
    if (!cached) throw error
    players = cached
  }
  return [...players, ...pending.filter((g) => !players.some((p) => p.id === g.id)).map(toPlayer)]
}

export function usePlayers() {
  return useQuery({ queryKey: KEY, queryFn: ({ signal }) => loadPlayers(signal), networkMode: 'always' })
}

/** Creates a guest, offline too. The id is final either way. */
export function useCreateGuest() {
  const queries = useQueryClient()
  return useCallback(
    async (name: string): Promise<Player> => {
      const guest = { id: crypto.randomUUID(), name: name.trim() }
      const owner = vault.owner()
      let player: Player
      try {
        player = await api.createGuest(guest)
      } catch (error) {
        if (!(error instanceof ApiError) || !error.isTransient) throw error
        await changePending(owner, (list) => [...list, guest])
        player = toPlayer(guest)
      }
      if (vault.owner() !== owner) return player
      // An answer still under way knows nothing of this guest.
      await queries.cancelQueries({ queryKey: KEY })
      queries.setQueryData<Player[]>(KEY, (old) => old && [...old.filter((p) => p.id !== player.id), player])
      if (!queries.getQueryData(KEY)) await queries.invalidateQueries({ queryKey: KEY })
      return player
    },
    [queries],
  )
}

/** Guests the server may not know yet; startMatch passes them along with the match. */
export async function pendingGuests(): Promise<PendingGuest[]> {
  return (await vault.load<PendingGuest[]>(PENDING)) ?? []
}

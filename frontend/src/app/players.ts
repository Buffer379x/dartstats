import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Player } from '../api/types'
import * as vault from '../offline/vault'

const KEY = ['players']
const PENDING = 'pending-guests'

type PendingGuest = { id: string; name: string }

const toPlayer = (g: PendingGuest): Player => ({
  id: g.id, name: g.name, userId: null, type: 'guest', isMe: false, canManage: true, archived: false,
})

/** Server list, or the last known one while offline, plus guests created offline. */
async function loadPlayers(): Promise<Player[]> {
  const owner = vault.owner()
  let players: Player[]
  let pending = (await vault.load<PendingGuest[]>(PENDING)) ?? []
  try {
    players = await api.players()
    for (const guest of pending) {
      if (players.some((p) => p.id === guest.id)) continue
      const player = await api.createGuest(guest)
      // It may have been merged into somebody who is on the list already.
      if (!players.some((p) => p.id === player.id)) players.push(player)
    }
    if (pending.length > 0 && vault.owner() === owner) await vault.save('cache', PENDING, [])
    pending = []
    if (vault.owner() === owner) await vault.save('cache', 'players', players)
  } catch (error) {
    if (!(error instanceof ApiError) || !error.isTransient) throw error
    const cached = await vault.load<Player[]>('players')
    if (!cached) throw error
    players = cached
  }
  return [...players, ...pending.filter((g) => !players.some((p) => p.id === g.id)).map(toPlayer)]
}

export function usePlayers() {
  return useQuery({ queryKey: KEY, queryFn: loadPlayers, networkMode: 'always' })
}

/** Creates a guest, offline too. The id is final either way. */
export function useCreateGuest() {
  const queries = useQueryClient()
  return useCallback(
    async (name: string): Promise<Player> => {
      const guest = { id: crypto.randomUUID(), name: name.trim() }
      let player: Player
      try {
        player = await api.createGuest(guest)
      } catch (error) {
        if (!(error instanceof ApiError) || !error.isTransient) throw error
        const pending = (await vault.load<PendingGuest[]>(PENDING)) ?? []
        await vault.save('cache', PENDING, [...pending, guest])
        player = toPlayer(guest)
      }
      queries.setQueryData<Player[]>(KEY, (old) => [...(old ?? []), player])
      return player
    },
    [queries],
  )
}

/** Guests the server may not know yet; startMatch passes them along with the match. */
export async function pendingGuests(): Promise<PendingGuest[]> {
  return (await vault.load<PendingGuest[]>(PENDING)) ?? []
}

import { pendingGuests } from '../app/players'
import type { MatchContext, Me } from '../api/types'
import { validateSetup, type GameConfig } from '../engine'
import { deviceId } from '../offline/device'
import { newLocalMatch, saveLocal, type LocalMatch, type NewMatchSide } from './localMatch'

/**
 * Creates a match on this device and returns its id. Works offline; opening the
 * match uploads it. Throws EngineError for an invalid setup.
 */
export async function startMatch(input: {
  me: Me
  config: GameConfig
  context: MatchContext
  sides: NewMatchSide[]
}): Promise<string> {
  validateSetup(input.config, input.sides.map((s) => ({ members: s.players.map((p) => p.id) })))
  const match = newLocalMatch({ ...input, deviceId: deviceId(), newGuests: await pendingGuests() })
  await saveLocal(match)
  return match.id
}

/** Same players and rules; the next side opens. */
export function rematchSides(match: LocalMatch): { name: string | null; playerIds: string[] }[] {
  const sides = match.meta.sides.map((s) => ({ name: s.name, playerIds: s.members.map((m) => m.playerId) }))
  return [...sides.slice(1), ...sides.slice(0, 1)]
}

import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import { pendingGuests } from '../app/players'
import type { Ghost, MatchContext, Me, TournamentFixtureRef } from '../api/types'
import { minDartsToFinish, validateSetup, type GameConfig } from '../engine'
import { shuffled } from '../ui/shuffled'
import { deviceId } from '../offline/device'
import * as vault from '../offline/vault'
import { fromDetail, loadLocal, newLocalMatch, saveLocal, type LocalMatch, type NewMatchSide } from './localMatch'
import { tryLockMatch } from './lock'
import { creation } from './upload'

/** Draws what the rules leave to chance: the numbers in Killer and random checkouts. */
export function drawn(config: GameConfig, sideCount: number): GameConfig {
  if (config.mode === 'killer') {
    return { ...config, numbers: shuffled(Array.from({ length: 20 }, (_, i) => i + 1)).slice(0, sideCount) }
  }
  if (config.mode === 'checkout' && config.program === 'random') {
    const finishes = Array.from({ length: 169 }, (_, i) => i + 2).filter((n) => minDartsToFinish(n, config.out) !== null)
    return { ...config, targets: shuffled(finishes).slice(0, config.attempts) }
  }
  return config
}

/**
 * Creates a match on this device and returns its id. Works offline; opening the
 * match uploads it. Throws EngineError for an invalid setup. With a bot or the ghost it is always training.
 */
export async function startMatch(input: {
  me: Me
  config: GameConfig
  context: MatchContext
  sides: NewMatchSide[]
  /** What the ghost throws, if it takes part. */
  ghost?: Ghost | null
  /** Code of the lobby in which the players gathered. */
  lobby?: string
  tournament?: TournamentFixtureRef
  /** Everybody enters their own visits. */
  remote?: boolean
  /** The match it is the rematch of, with `remote`. Returns the one that somebody else has begun, if so. */
  rematchOf?: string
}): Promise<string> {
  const config = drawn(input.config, input.sides.length)
  validateSetup(config, input.sides.map((s) => ({ members: s.players.map((p) => p.id) })))
  const context = input.sides.some((s) => s.players.some((p) => p.type === 'bot')) ? 'training' : input.context
  // At random means another order each time, also where the legs are known from before.
  const ghost = input.ghost?.kind === 'random' ? { ...input.ghost, legs: shuffled(input.ghost.legs) } : input.ghost
  const match = newLocalMatch({ ...input, ghost, config, context, deviceId: deviceId(), newGuests: await pendingGuests() })
  if (match.create && match.rematchOf && match.guests.length === 0) {
    // Two devices may ask at the same moment. The server decides which one begins, so it is asked before anybody throws.
    const owner = vault.owner()
    let begun = match
    try {
      begun = fromDetail(await api.createMatch(creation(match.create, match.rematchOf)))
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      if (error.code === 'rematch_begun' && error.body?.rematch) return error.body.rematch
      // Otherwise it begins here, and the upload sorts it out.
    }
    // Another tab may have found it on the server and entered something by now.
    await tryLockMatch(match.id, async () => {
      if (!vault.takenOver(owner) && !(await loadLocal(match.id))) await saveLocal(begun)
    })
    return match.id
  }
  await saveLocal(match)
  return match.id
}

/** Same players and rules; the next side opens. */
export function rematchSides(match: LocalMatch): { name: string | null; playerIds: string[] }[] {
  const sides = match.meta.sides.map((s) => ({ name: s.name, playerIds: s.members.map((m) => m.playerId) }))
  return [...sides.slice(1), ...sides.slice(0, 1)]
}

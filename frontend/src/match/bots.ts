import type { Player } from '../api/types'
import { effectiveVisits, type VisitInput } from '../engine'
import { eventsOf, type LocalMatch } from './localMatch'

/** Same as in backend/app/Services/Bots.php. The ids are fixed, so a bot can be chosen offline. */
const ID = 'b0700000-0000-4000-8000-0000000000'

/** Throws legs somebody has played before, see ghost.ts. */
export const GHOST_ID = 'b0700000-0000-4000-8000-000000000099'

/** The three-dart average each strength reaches at 501 double out, weakest first. Held by botThrow.test.ts. */
export const BOT_AVERAGES = [25, 30, 36, 43, 50, 58, 66, 75, 85, 95] as const

export const BOT_LEVELS = BOT_AVERAGES.length

/** The strength of a bot, or null for a person. */
export function botLevel(playerId: string): number | null {
  if (!playerId.startsWith(ID)) return null
  const level = Number(playerId.slice(ID.length))
  return level >= 1 && level <= BOT_LEVELS ? level : null
}

export function botPlayer(level: number): Player {
  return {
    id: ID + String(level).padStart(2, '0'),
    name: `Dart Bot ${level}`,
    userId: null, type: 'bot', isMe: false, canManage: false, archived: false,
  }
}

export const ghostPlayer: Player = { ...botPlayer(1), id: GHOST_ID, name: 'Ghost' }

/** The bot or ghost with this id, or undefined for a person. */
export function knownBot(playerId: string): Player | undefined {
  if (playerId === GHOST_ID) return ghostPlayer
  const level = botLevel(playerId)
  return level === null ? undefined : botPlayer(level)
}

/** Who does not throw by themselves, by participant: bots with their strength and the ghost. */
export function botsIn(match: Pick<LocalMatch, 'meta'>): Map<string, number | 'ghost'> {
  return new Map(
    match.meta.sides.flatMap((s) => s.members).flatMap((m): [string, number | 'ghost'][] => {
      const bot = m.playerId === GHOST_ID ? 'ghost' : botLevel(m.playerId)
      return bot === null ? [] : [[m.id, bot]]
    }),
  )
}

/**
 * How much has to be taken back to reach the last thing a person entered: what a bot threw after
 * it goes too. 0 if there is nothing.
 */
export function undoSteps(match: LocalMatch): number {
  const bots = botsIn(match)
  const visits = effectiveVisits(eventsOf(match))
  const last = visits.findLastIndex(({ input }) => input === 'stop' || !bots.has(input.participant))
  return last < 0 ? 0 : visits.length - last
}

/**
 * What has been thrown, in order. The same course means the same score, whoever entered it and however
 * often something was taken back in between. What is missing and what is null is the same here: the
 * server writes down both as null.
 */
export function courseOf(visits: readonly { input: VisitInput | 'stop' }[]): string {
  return JSON.stringify(visits.map(({ input }) => {
    if (input === 'stop') return input
    if (input.kind === 'darts') return [input.participant, input.darts]
    return [input.participant, input.total, input.bust ?? false, input.dartsUsed ?? null, input.doubleAttempts ?? null]
  }))
}

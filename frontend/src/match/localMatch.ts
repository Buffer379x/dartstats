import type {
  CreateMatchRequest, Ghost, MatchContext, MatchDetail, MatchListItem, MatchMeta, Me, Player, ScoreMeta, StoredEvent, TournamentFixtureRef,
} from '../api/types'
import { replay, type GameConfig, type MatchEvent, type MatchState } from '../engine'
import * as vault from '../offline/vault'

export type OutboxEvent = MatchEvent & { createdAt: string }

/**
 * Why local input cannot be sent:
 * - lease_lost: another device took over scoring
 * - version_conflict: the server holds entries this device does not know
 * - rejected: the server refused the content
 */
export type ConflictReason = 'lease_lost' | 'version_conflict' | 'rejected'

export interface LocalMatch {
  id: string
  meta: MatchMeta
  /** Events the server has confirmed. */
  acked: StoredEvent[]
  /** Events only this device has, in order. */
  outbox: OutboxEvent[]
  /** Set while the match itself has not been uploaded. */
  create: CreateMatchRequest | null
  /**
   * Goes with `create`. Kept apart from it, because a version from before 0.10.0 sends all of `create`, and its
   * server refuses what it does not know.
   */
  rematchOf?: string
  /** The same: the others are asked first. */
  invite?: boolean
  /** Guests created offline that must exist before the match. */
  guests: { id: string; name: string }[]
  /** What the ghost throws. Copies from before 0.6.0 know nothing of it. */
  ghost?: Ghost | null
  /** In a match where everybody enters their own visits: see MatchSession.claimed. */
  claimed?: number
  conflict: { reason: ConflictReason; code: string; server: MatchDetail | null } | null
}

export const isUnsynced = (m: LocalMatch) => m.create !== null || m.outbox.length > 0

export const unsyncedIds = (matches: readonly LocalMatch[]) => new Set(matches.filter(isUnsynced).map((m) => m.id))

export const eventsOf = (m: LocalMatch): MatchEvent[] => [...m.acked, ...m.outbox]

export const engineSides = (meta: Pick<ScoreMeta, 'sides'>) =>
  meta.sides.map((s) => ({ members: s.members.map((p) => p.id) }))

export const stateOf = (m: LocalMatch): MatchState => replay(m.meta.config, engineSides(m.meta), eventsOf(m))

export const fromDetail = ({ events, ghost, ...meta }: MatchDetail): LocalMatch => ({
  id: meta.id, meta, acked: events, outbox: [], create: null, guests: [], ghost, conflict: null,
})

export interface NewMatchSide {
  name: string | null
  players: Player[]
}

export function newLocalMatch(input: {
  me: Me
  deviceId: string
  config: GameConfig
  context: MatchContext
  sides: NewMatchSide[]
  /** Players of this list that the server does not know yet. */
  newGuests: { id: string; name: string }[]
  ghost?: Ghost | null
  tournament?: TournamentFixtureRef
  remote?: boolean
  rematchOf?: string
}): LocalMatch {
  const id = crypto.randomUUID()
  const startedAt = new Date().toISOString()
  // Whoever plays somewhere else says first whether they are there.
  const isOther = (p: Player) => p.type === 'user' && p.id !== input.me.playerId
  const invite = input.remote === true && input.sides.some((side) => side.players.some(isOther))
  const sides = input.sides.map((side) => ({
    name: side.name,
    members: side.players.map((p) => ({
      id: crypto.randomUUID(), playerId: p.id, name: p.name, type: p.type, consent: invite && isOther(p) ? 'pending' as const : 'accepted' as const,
    })),
  }))
  const used = new Set(sides.flatMap((s) => s.members.map((m) => m.playerId)))
  return {
    id,
    meta: {
      id, config: input.config, context: input.context, sides, status: 'live', version: 0, revision: 0,
      leaseEpoch: 1, controllerDeviceId: input.deviceId, controllerName: input.me.name, createdBy: input.me.id,
      scorekeepers: [], permissions: { score: true, manage: true }, tournament: input.tournament ?? null,
      remote: input.remote ?? false, waiting: invite, rematch: null, startedAt, finishedAt: null, winner: null,
    },
    acked: [],
    outbox: [],
    create: {
      id, config: input.config, context: input.context, startedAt, deviceId: input.deviceId,
      sides: sides.map((s) => ({ name: s.name, members: s.members.map((m) => ({ id: m.id, playerId: m.playerId })) })),
      ...(input.ghost ? { ghost: input.ghost } : {}),
      ...(input.tournament ? { tournament: input.tournament } : {}),
      ...(input.remote ? { remote: true } : {}),
    },
    ...(invite ? { invite } : {}),
    ...(input.remote && input.rematchOf ? { rematchOf: input.rematchOf } : {}),
    guests: input.newGuests.filter((g) => used.has(g.id)),
    ghost: input.ghost ?? null,
    conflict: null,
  }
}

export function toListItem(m: LocalMatch): MatchListItem {
  const state = stateOf(m)
  return {
    id: m.id, revision: m.meta.revision, config: m.meta.config, context: m.meta.context,
    status: m.meta.status === 'aborted' ? 'aborted' : state.status,
    startedAt: m.meta.startedAt, finishedAt: m.meta.finishedAt, winner: state.winner,
    sides: m.meta.sides.map((side, i) => ({
      name: side.name,
      members: side.members.map(({ playerId, name }) => ({ playerId, name })),
      setsWon: state.sides[i].setsWon, legsWon: state.sides[i].legsWon, points: state.sides[i].points,
      ...(state.sides[i].place === undefined ? {} : { place: state.sides[i].place }),
    })),
    myConsent: null,
    waiting: m.meta.waiting,
  }
}

const key = (id: string) => `match:${id}`
export const saveLocal = (m: LocalMatch) => vault.save('match', key(m.id), m, isUnsynced(m))
export const loadLocal = (id: string) => vault.load<LocalMatch>(key(id))
export const loadAllLocal = () => vault.loadAll<LocalMatch>('match')
export const removeLocal = (id: string) => vault.remove(key(id))

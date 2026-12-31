import i18n from '../i18n'
import type { MatchListItem, MatchSide } from '../api/types'
import type { GameConfig, MatchState, VisitRecord } from '../engine'

/** How it is played, without the mode: "Double Out, First to 3 Legs". */
export function formatRules(config: GameConfig): string {
  const t = i18n.t.bind(i18n)
  const { type, legs, sets } = config.format
  const parts: string[] = []
  if (config.mode === 'x01') {
    if (config.in !== 'straight') parts.push(`${t(`newMatch.${config.in}`)} In`)
    parts.push(`${t(`newMatch.${config.out}`)} Out`)
  }
  const kind = type === 'best_of' ? t('newMatch.bestOf') : t('newMatch.firstTo')
  const legsText = t('match.countLegs', { count: legs })
  parts.push(`${kind} ${sets > 1 ? `${t('match.countSets', { count: sets })}, ${legsText}` : legsText}`)
  return parts.join(', ')
}

export function formatConfigSummary(config: GameConfig): string {
  return `${formatModeShort(config)}, ${formatRules(config)}`
}

export function formatModeShort(config: GameConfig): string {
  if (config.mode === 'x01') return String(config.start)
  const t = i18n.t.bind(i18n)
  return `Cricket ${t(`newMatch.${config.variant}`)}`
}

export function sideDisplayName(
  side: Pick<MatchSide, 'name'> & { members: { name: string }[] },
): string {
  if (side.name && side.name.trim()) return side.name.trim()
  return side.members.map((m) => m.name).join(' & ')
}

/**
 * One list of what is stored here and what the server knows. The own record counts while it holds
 * input the server has not got, otherwise the newer one of the two: the other may be a copy of a
 * match that went on elsewhere, or a list from before the last visit.
 */
export function mergeMatchLists(
  local: MatchListItem[],
  server: MatchListItem[],
  unsynced: ReadonlySet<string>,
): MatchListItem[] {
  const map = new Map<string, MatchListItem>()
  const newer = (item: MatchListItem) => item.revision > (map.get(item.id)?.revision ?? -1)
  for (const item of server) if (newer(item)) map.set(item.id, item)
  for (const item of local) if (unsynced.has(item.id) || newer(item)) map.set(item.id, item)
  return [...map.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

/** On different sides, like the server filters. */
export function playedAgainst(match: MatchListItem, me: string, opponent: string): boolean {
  const sideOf = (id: string) => match.sides.findIndex((s) => s.members.some((p) => p.playerId === id))
  const own = sideOf(me)
  const other = sideOf(opponent)
  return own >= 0 && other >= 0 && own !== other
}

/** The visits of each leg in the order they were played. */
export function visitsByLeg(visits: readonly VisitRecord[]): { set: number; leg: number; visits: VisitRecord[] }[] {
  const legs: { set: number; leg: number; visits: VisitRecord[] }[] = []
  for (const visit of visits) {
    const last = legs.at(-1)
    if (last && last.set === visit.set && last.leg === visit.leg) last.visits.push(visit)
    else legs.push({ set: visit.set, leg: visit.leg, visits: [visit] })
  }
  return legs
}

/** What belongs beside the board. Right after a leg there is nothing to show yet, so the finished one stays. */
export const latestVisits = (state: MatchState): VisitRecord[] => visitsByLeg(state.visits).at(-1)?.visits ?? []

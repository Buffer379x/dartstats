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

export function mergeMatchLists(local: MatchListItem[], server: MatchListItem[]): MatchListItem[] {
  const map = new Map<string, MatchListItem>()
  for (const item of server) map.set(item.id, item)
  // Local state takes precedence for unsynced/live matches.
  for (const item of local) map.set(item.id, item)
  return [...map.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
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

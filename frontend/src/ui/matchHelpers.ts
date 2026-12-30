import i18n from '../i18n'
import type { MatchListItem, MatchSide } from '../api/types'
import type { GameConfig } from '../engine'

export function formatConfigSummary(config: GameConfig): string {
  const t = i18n.t.bind(i18n)
  const fmt = config.format
  const fmtType = fmt.type === 'best_of' ? t('newMatch.bestOf') : t('newMatch.firstTo')
  const fmtParts: string[] = []
  if (fmt.sets > 1) fmtParts.push(`${fmt.sets} ${t('newMatch.sets')}`)
  fmtParts.push(`${fmt.legs} ${t('newMatch.legs')}`)
  const formatText = `${fmtType} ${fmtParts.join(' · ')}`

  if (config.mode === 'x01') {
    const rules: string[] = []
    if (config.in !== 'straight') rules.push(`${t(`newMatch.${config.in}`)} In`)
    rules.push(`${t(`newMatch.${config.out}`)} Out`)
    return `${config.start} · ${rules.join(' / ')} · ${formatText}`
  }

  return `Cricket ${t(`newMatch.${config.variant}`)} · ${formatText}`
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

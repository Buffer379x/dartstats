import { useTranslation } from 'react-i18next'
import type { MatchListItem } from '../api/types'
import { useMe } from '../app/session'
import { fmtDay } from '../ui/format'
import { formatModeShort, sideDisplayName } from '../ui/matchHelpers'
import { formatPlace, isDecidedByPoints, resultLabel, sideResult } from '../ui/modes'
import { OutcomeTag, Tag, type Outcome } from '../ui/primitives'
import './MatchRow.css'

/** A match in a list, told from the side of whoever is signed in: their own result comes first. */
export function MatchRow({
  match,
  selected = false,
  unsynced = false,
  inTraining = false,
  onClick,
}: {
  match: MatchListItem
  selected?: boolean
  unsynced?: boolean
  /** On the training screen every row is training, so the row is named after what was played. */
  inTraining?: boolean
  onClick: () => void
}) {
  const { t } = useTranslation()
  const me = useMe()
  const mine = match.sides.findIndex((s) => s.members.some((p) => p.playerId === me.playerId))
  const wonBy = (i: number) => (match.config.format.sets > 1 ? match.sides[i].setsWon : match.sides[i].legsWon)
  const names = match.sides.map(sideDisplayName)

  let title = names.join(match.sides.length > 2 ? ', ' : ' – ')
  let result: string | null = null
  if (match.sides.length === 2) {
    const first = Math.max(0, mine)
    result = [first, 1 - first].map((i) => sideResult(match.config, match.sides[i], false)).join(':')
    if (mine >= 0) title = t('match.against', { name: names[1 - mine] })
  } else if (match.sides.length === 1) {
    const alone = match.context === 'training' ? t('nav.training') : t('match.alone')
    title = inTraining ? formatModeShort(match.config) : mine >= 0 ? alone : `${names[0]}, ${alone}`
  }

  // Alone there is nobody to win against. What was reached counts.
  const points = match.sides.length === 1 && isDecidedByPoints(match.config)
  if (points && match.status === 'finished') result = sideResult(match.config, match.sides[0], true)

  const outcome =
    match.status === 'live'
      ? t(match.waiting ? 'invite.waiting' : 'history.statusLive')
      : match.status === 'aborted'
        ? t('history.statusAborted')
        : points
          ? result === null ? '' : resultLabel(match.config)
          : match.sides.length === 1
          ? t(match.config.format.sets > 1 ? 'match.countSets' : 'match.countLegs', { count: wonBy(0) })
          : match.winner === null
            ? ''
            : match.winner === mine
              ? t('match.won')
              : mine >= 0 && match.sides[mine].place
                ? t('match.placeOf', { place: formatPlace(match.sides[mine].place) })
              : mine >= 0 && match.sides.length === 2
                ? t('match.lost')
                : t('match.wonBy', { name: names[match.winner] })

  // Won or lost is only said of the own matches.
  const tone: Outcome =
    match.status === 'live' ? 'live' : match.status !== 'finished' || mine < 0 || match.sides.length < 2 || match.winner === null ? 'neutral' : match.winner === mine ? 'won' : match.sides.length === 2 ? 'lost' : 'neutral'

  return (
    <button type="button" className={`list-row match-row ${selected ? 'selected' : ''}`} aria-current={selected || undefined} onClick={onClick}>
      <span className="grow">
        <span className="match-row-title truncate">{title}</span>
        <span className="small muted">
          {inTraining && match.sides.length === 1 ? '' : `${formatModeShort(match.config)}, `}
          {fmtDay(match.startedAt)}
          {unsynced ? <Tag tone="warning"> {t('home.localOnly')}</Tag> : null}
          {match.myConsent === 'pending' ? <Tag tone="warning"> {t('history.unconfirmed')}</Tag> : null}
        </span>
      </span>
      <span className="match-row-result">
        {!outcome ? null : tone === 'neutral' ? <span className="small muted">{outcome}</span> : <OutcomeTag outcome={tone}>{outcome}</OutcomeTag>}
        {result ? <span className="match-row-score fig fig-md">{result}</span> : null}
      </span>
    </button>
  )
}

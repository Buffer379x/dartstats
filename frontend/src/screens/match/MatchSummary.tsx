import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import type { MatchState } from '../../engine'
import { IconUndo } from '../../ui/icons'
import { formatConfigSummary, sideDisplayName } from '../../ui/matchHelpers'
import { Button } from '../../ui/primitives'
import { MatchStatsView } from '../stats/MatchStatsView'

export function MatchSummary({
  meta,
  state,
  canUndo,
  onUndo,
  onRematch,
  onBackHome,
  rematchBusy,
}: {
  meta: MatchMeta
  state: MatchState
  canUndo: boolean
  onUndo: () => void
  onRematch: () => void
  onBackHome: () => void
  rematchBusy: boolean
}) {
  const { t } = useTranslation()
  const withSets = meta.config.format.sets > 1
  const alone = meta.sides.length === 1
  const winner = state.winner

  // The winner's result comes first, like it is said aloud.
  const order = state.sides.map((_, i) => i).sort((a, b) => Number(b === winner) - Number(a === winner))
  const result = meta.sides.length === 2 ? order.map((i) => (withSets ? state.sides[i].setsWon : state.sides[i].legsWon)) : null

  return (
    <div className="summary">
      <div className="summary-result">
        <div>
          <h1 className="summary-title">
            {alone || winner === null ? t('match.matchFinished') : t('match.matchWon', { name: sideDisplayName(meta.sides[winner]) })}
          </h1>
          <p>{formatConfigSummary(meta.config)}</p>
        </div>
        {result ? <span className="summary-score fig">{result.join(' : ')}</span> : null}
      </div>

      <div className="summary-actions">
        <Button variant="primary" size="lg" disabled={rematchBusy} onClick={onRematch}>
          {alone ? t('match.again') : t('match.rematch')}
        </Button>
        <Button size="lg" onClick={onBackHome}>
          {t('match.backHome')}
        </Button>
        {canUndo ? (
          <Button variant="ghost" size="lg" onClick={onUndo}>
            <IconUndo size={20} />
            {t('match.undo')}
          </Button>
        ) : null}
      </div>

      <MatchStatsView meta={meta} state={state} />
    </div>
  )
}

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { MatchMeta, PlayerStats } from '../../api/types'
import { bestResult, type MatchState } from '../../engine'
import { engineSides } from '../../match/localMatch'
import { IconUndo } from '../../ui/icons'
import { formatConfigSummary, sideDisplayName } from '../../ui/matchHelpers'
import { formatResult, isBetter, isDecidedByPoints, programKey, resultLabel, sideResult } from '../../ui/modes'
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
  const queries = useQueryClient()
  const { config } = meta
  const alone = meta.sides.length === 1
  const winner = state.winner

  // The winner's result comes first, like it is said aloud.
  const order = state.sides.map((_, i) => i).sort((a, b) => Number(b === winner) - Number(a === winner))
  const result = meta.sides.length === 2 ? order.map((i) => sideResult(config, state.sides[i], false)).join(' : ') : null

  const own = alone && isDecidedByPoints(config) ? bestResult(config, engineSides(meta), state, 0) : null
  // As it was when the training screen was open. Nothing is said where that is not known.
  const [best] = useState(
    () =>
      queries
        .getQueryData<PlayerStats>(['stats', meta.sides[0].members[0].playerId, 'training'])
        ?.programs?.find((p) => programKey(p.config) === programKey(config))?.best ?? null,
  )
  const record = own !== null && best !== null && isBetter(config, own, best)

  return (
    <div className="summary">
      <div className="summary-result">
        <div>
          <h1 className="summary-title">
            {meta.context === 'training' ? t('training.finished') : alone || winner === null ? t('match.matchFinished') : t('match.matchWon', { name: sideDisplayName(meta.sides[winner]) })}
          </h1>
          <p>{formatConfigSummary(config)}</p>
          {own !== null && best !== null ? (
            <p>{record ? t('modes.newBest', { best: formatResult(config, best) }) : t('modes.best', { best: formatResult(config, best) })}</p>
          ) : null}
        </div>
        {result ? <span className={`summary-score fig ${result.length > 5 ? 'summary-score-long' : ''}`}>{result}</span> : null}
        {own !== null ? (
          <span className="summary-own" data-testid="own-result">
            <span className="summary-score fig">{formatResult(config, own)}</span>
            <span>{resultLabel(config)}</span>
          </span>
        ) : null}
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

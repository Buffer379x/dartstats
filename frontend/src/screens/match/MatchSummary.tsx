import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { MatchMeta, PlayerStats, ProgramStats } from '../../api/types'
import { bestResult, type MatchState } from '../../engine'
import { engineSides } from '../../match/localMatch'
import { IconUndo } from '../../ui/icons'
import { formatConfigSummary, sideDisplayName } from '../../ui/matchHelpers'
import { formatPlace, formatResult, isBetter, isDecidedByPoints, programKey, resultLabel, sideResult } from '../../ui/modes'
import { Block, Button } from '../../ui/primitives'
import { useMe } from '../../app/session'
import { MatchStatsView } from '../stats/MatchStatsView'
import { NewAchievements } from './NewAchievements'

export function MatchSummary({
  meta,
  state,
  canUndo,
  onUndo,
  onRematch,
  onBackHome,
  onTournament,
  rematchBusy,
  rematchBegun,
  saved,
  children,
}: {
  meta: MatchMeta
  state: MatchState
  canUndo: boolean
  onUndo: () => void
  onRematch: () => void
  onBackHome: () => void
  /** Only for a match of a tournament: the next one is chosen there. */
  onTournament?: () => void
  rematchBusy: boolean
  /** On the device of somebody else. */
  rematchBegun: boolean
  /** The server has all of it. */
  saved: boolean
  /** Below the statistics. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const queries = useQueryClient()
  const me = useMe()
  const { config } = meta
  const alone = meta.sides.length === 1
  const winner = state.winner

  // The winner's result comes first, like it is said aloud.
  const order = state.sides.map((_, i) => i).sort((a, b) => Number(b === winner) - Number(a === winner))
  const result = meta.sides.length === 2 ? order.map((i) => sideResult(config, state.sides[i], false)).join(' : ') : null

  // Those who had not finished when it was ended stand last, in the order they threw.
  const ranking = config.format.places
    ? state.sides.map((s, i) => ({ side: i, place: s.place ?? null })).sort((a, b) => (a.place ?? 99) - (b.place ?? 99))
    : null

  const own = alone && isDecidedByPoints(config) ? bestResult(config, engineSides(meta), state, 0) : null
  // As it was when the training screen was open. Nothing is said where that is not known.
  const known = ['stats', meta.sides[0].members[0].playerId, 'training']
  const isThis = (p: ProgramStats) => programKey(p.config) === programKey(config)
  const [best] = useState(() =>
    meta.context === 'training' ? (queries.getQueryData<PlayerStats>(known)?.programs.find(isThis)?.best ?? null) : null,
  )
  const record = own !== null && best !== null && isBetter(config, own, best)

  // Straight on to the next round nobody asks the server again, so the record has to be remembered here.
  const again = () => {
    if (record) {
      queries.setQueryData<PlayerStats>(
        known,
        (stats) => stats && { ...stats, programs: stats.programs.map((p) => (isThis(p) ? { ...p, best: own, bestAt: new Date().toISOString() } : p)) },
      )
    }
    onRematch()
  }

  return (
    <div className="summary">
      <Block className="summary-head">
        <div className="summary-result">
          <div>
            <h1 className="summary-title">
              {alone && meta.context === 'training' ? t('training.finished') : alone || winner === null ? t('match.matchFinished') : t('match.matchWon', { name: sideDisplayName(meta.sides[winner]) })}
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

        {ranking ? (
          <ol className="ranking" aria-label={t('match.places')}>
            {ranking.map(({ side, place }) => (
              <li key={side} className={place === null ? 'muted' : undefined}>
                <span className="ranking-place fig">{formatPlace(place)}</span>
                <span className="truncate">{sideDisplayName(meta.sides[side])}</span>
              </li>
            ))}
          </ol>
        ) : null}

        <div className="summary-actions">
          {onTournament ? (
            <Button variant="primary" size="lg" onClick={onTournament}>
              {t('tournament.back')}
            </Button>
          ) : (
            <Button variant="primary" size="lg" disabled={rematchBusy} onClick={again}>
              {alone ? t('match.again') : t(rematchBegun ? 'match.toRematch' : 'match.rematch')}
            </Button>
          )}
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
      </Block>

      {/* Below the buttons: it comes in late and must not move them. */}
      {saved && meta.sides.some((side) => side.members.some((m) => m.playerId === me.playerId)) ? <NewAchievements matchId={meta.id} /> : null}

      <MatchStatsView meta={meta} state={state} />

      {children}
    </div>
  )
}

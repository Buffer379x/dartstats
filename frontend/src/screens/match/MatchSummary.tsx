import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import { summarize, type MatchState } from '../../engine'
import { fmtDec, fmtInt, fmtPct, NULL_DISPLAY } from '../../ui/format'
import { IconPlay, IconUndo } from '../../ui/icons'
import { formatConfigSummary, sideDisplayName } from '../../ui/matchHelpers'
import { Button, Card } from '../../ui/primitives'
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
  const isX01 = meta.config.mode === 'x01'
  const showSets = meta.config.format.sets > 1

  const participants = useMemo(
    () => meta.sides.flatMap((s, sideIdx) => s.members.map((m) => ({ ...m, sideIdx }))),
    [meta.sides],
  )
  const summaries = useMemo(
    () => summarize(state, participants.map((p) => p.id)),
    [state, participants],
  )

  const winnerName = state.winner !== null ? sideDisplayName(meta.sides[state.winner]) : null
  const finalScore =
    meta.sides.length === 2
      ? showSets
        ? `${state.sides[0].setsWon} : ${state.sides[1].setsWon}`
        : `${state.sides[0].legsWon} : ${state.sides[1].legsWon}`
      : null

  return (
    <div className="summary-scroll">
      <div className="winner-card">
        <span className="stat-label">{t('match.matchFinished')}</span>
        <h2 className="page-title">
          {winnerName ? t('match.matchWon', { name: winnerName }) : t('match.matchFinished')}
        </h2>
        {finalScore ? <div className="winner-score">{finalScore}</div> : null}
        <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
          {formatConfigSummary(meta.config)}
        </p>
        <div className="row" style={{ marginTop: 'var(--sp-2)', flexWrap: 'wrap', justifyContent: 'center' }}>
          <Button variant="primary" disabled={rematchBusy} onClick={onRematch}>
            <IconPlay size={18} />
            {t('match.rematch')}
          </Button>
          <Button variant="secondary" onClick={onBackHome}>
            {t('match.backHome')}
          </Button>
          {canUndo ? (
            <Button variant="ghost" onClick={onUndo}>
              <IconUndo size={18} />
              {t('match.undo')}
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <div className="card-header">
          <h3 className="card-title">{t('match.summary')}</h3>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('match.statsColPlayer')}</th>
                <th className="num">{t('match.legsShort')}</th>
                {isX01 ? (
                  <>
                    <th className="num">{t('match.statsColAvg')}</th>
                    <th className="num">{t('match.statsColFirst9')}</th>
                    <th className="num">{t('match.statsColHigh')}</th>
                    <th className="num">{t('match.statsColTons')}</th>
                    <th className="num">{t('match.statsColCheckouts')}</th>
                    <th className="num">{t('match.statsColHighCo')}</th>
                    <th className="num">{t('match.statsColDoubles')}</th>
                  </>
                ) : (
                  <>
                    <th className="num">{t('match.statsColMpr')}</th>
                    <th className="num">{t('match.statsColMarks')}</th>
                  </>
                )}
                <th className="num">{t('match.statsColDarts')}</th>
              </tr>
            </thead>
            <tbody>
              {participants.map((p, idx) => {
                const s = summaries[idx]
                const sideState = state.sides[p.sideIdx]
                const doublePct =
                  s.doubleHits !== null && s.doubleAttempts !== null && s.doubleAttempts > 0
                    ? `${s.doubleHits}/${s.doubleAttempts} (${fmtPct(s.doubleHits / s.doubleAttempts, 0)})`
                    : s.doubleHits !== null && s.doubleAttempts === 0
                      ? '0/0'
                      : NULL_DISPLAY

                return (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 600 }}>{p.name}</td>
                    <td className="num">{sideState.legsTotal}</td>
                    {isX01 ? (
                      <>
                        <td className="num" style={{ fontWeight: 700, color: 'var(--primary)' }}>
                          {fmtDec(s.average, 2)}
                        </td>
                        <td className="num">{fmtDec(s.first9, 2)}</td>
                        <td className="num">{fmtInt(s.highest)}</td>
                        <td className="num">
                          {s.count60}/{s.count100}/{s.count140}/{s.count180}
                        </td>
                        <td className="num">{fmtInt(s.checkouts)}</td>
                        <td className="num">{fmtInt(s.highestCheckout)}</td>
                        <td className="num">{doublePct}</td>
                      </>
                    ) : (
                      <>
                        <td className="num" style={{ fontWeight: 700, color: 'var(--primary)' }}>
                          {fmtDec(s.marksPerRound, 2)}
                        </td>
                        <td className="num">{fmtInt(s.marks)}</td>
                      </>
                    )}
                    <td className="num">{fmtInt(s.darts)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <MatchStatsView meta={meta} state={state} />
    </div>
  )
}

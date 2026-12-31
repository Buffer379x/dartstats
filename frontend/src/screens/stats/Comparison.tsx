import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import { summarize, summarizeSides, type MatchState, type ParticipantSummary } from '../../engine'
import { fmtDec, fmtInt, NULL_DISPLAY } from '../../ui/format'
import { sideDisplayName } from '../../ui/matchHelpers'
import './Comparison.css'

interface Row {
  label: string
  /** For the head of a column, where there is little room. */
  short?: string
  value: (s: ParticipantSummary, side: number) => string
  /** Only once the match is looked at in full. */
  full?: boolean
  /** Already on the board of a match with many players, or not worth a column there. */
  onBoard?: boolean
}

/**
 * The figures of a match side by side: two players face each other, more of them share a table.
 * While playing a team counts as one, afterwards every player.
 */
export function Comparison({
  meta,
  state,
  full = false,
}: {
  meta: Pick<MatchMeta, 'config' | 'sides'>
  state: MatchState
  full?: boolean
}) {
  const { t } = useTranslation()
  const columns = useMemo(() => {
    if (!full) return summarizeSides(state).map((summary, i) => ({ name: sideDisplayName(meta.sides[i]), summary, side: i }))
    const members = meta.sides.flatMap((s, side) => s.members.map((m) => ({ ...m, side })))
    return summarize(state, members.map((m) => m.id)).map((summary, i) => ({ name: members[i].name, summary, side: members[i].side }))
  }, [meta.sides, state, full])

  const legs: Row = { label: t('newMatch.legs'), value: (_, side) => fmtInt(state.sides[side].legsTotal), full: true }
  const visits: Row = { label: t('match.statsColVisits'), value: (s) => fmtInt(s.visits), full: true }
  const rows: Row[] =
    meta.config.mode === 'x01'
      ? [
          legs,
          { label: t('stats.average'), short: t('match.avgShort'), value: (s) => fmtDec(s.average, 2), onBoard: true },
          { label: t('stats.first9'), value: (s) => fmtDec(s.first9, 2) },
          { label: t('stats.highestVisit'), short: t('match.statsColHigh'), value: (s) => fmtInt(s.highest) },
          { label: '60–99', value: (s) => fmtInt(s.count60), full: true },
          { label: '100–139', value: (s) => fmtInt(s.count100) },
          { label: '140–179', value: (s) => fmtInt(s.count140) },
          { label: '180', value: (s) => fmtInt(s.count180) },
          { label: t('match.statsColCheckouts'), value: (s) => fmtInt(s.checkouts), full: true },
          { label: t('stats.checkoutHighest'), short: t('match.statsColHighCo'), value: (s) => fmtInt(s.highestCheckout), full: true },
          {
            label: t('match.statsColDoubles'),
            value: (s) => (s.doubleAttempts === null ? NULL_DISPLAY : `${s.doubleHits}/${s.doubleAttempts}`),
            onBoard: true,
          },
          { label: t('match.statsColDarts'), value: (s) => fmtInt(s.darts), onBoard: true },
          visits,
        ]
      : [
          legs,
          { label: t('stats.cricketMpr'), short: t('match.mprShort'), value: (s) => fmtDec(s.marksPerRound, 2) },
          { label: t('match.statsColMarks'), value: (s) => fmtInt(s.marks) },
          { label: t('match.statsColDarts'), value: (s) => fmtInt(s.darts) },
          visits,
        ]
  // Next to a board with many players, which shows their averages already, only what fits.
  const shown = rows.filter((row) => full || (!row.full && !(columns.length > 2 && row.onBoard)))

  if (columns.length > 2) {
    return (
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t('match.statsColPlayer')}</th>
              {shown.map((row) => (
                <th key={row.label} className="num">
                  {row.short ?? row.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {columns.map((c, i) => (
              <tr key={i}>
                <td>{c.name}</td>
                {shown.map((row) => (
                  <td key={row.label} className="num">
                    {row.value(c.summary, c.side)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <div>
      {full && columns.length === 2 ? (
        <div className="versus-names">
          {columns.map((c, i) => (
            <span key={i} className="truncate">
              {c.name}
            </span>
          ))}
        </div>
      ) : null}
      <dl className={`versus ${columns.length === 1 ? 'versus-solo' : ''}`}>
        {shown.map((row) => (
          <div key={row.label} className="versus-row">
            <dt>{row.label}</dt>
            {columns.map((c, i) => (
              <dd key={i} className="fig">
                <span className="sr-only">{c.name}: </span>
                <span>{row.value(c.summary, c.side)}</span>
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </div>
  )
}

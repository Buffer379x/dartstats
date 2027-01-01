import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PlayerStats } from '../../api/types'
import { TrendLineChart } from '../../ui/Charts'
import { fmtDec, fmtPct } from '../../ui/format'
import { SegmentedControl } from '../../ui/primitives'
import { trendPoints, trendStep, type Measure } from './periods'
import { usePeriodLabel } from './usePeriodLabel'

const LABELS = { average: 'stats.average', first9: 'stats.first9', checkout: 'stats.checkoutRate' } as const

/** The most important figure and how it developed. Without X01 in the selection the marks take its place. */
export function LeadSection({ players }: { players: { name: string; stats: PlayerStats }[] }) {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState<Measure>('average')
  const pair = players.length > 1
  const x01 = players.some(({ stats }) => stats.x01.visits > 0)
  const attempts = players.some(({ stats }) => stats.checkout.recordedAttempts > 0)
  const measure = chosen === 'checkout' && !attempts ? 'average' : chosen

  const step = trendStep(
    // Days without an attempt at a double do not stretch the checkout rate.
    players.flatMap(({ stats }) => stats.trend.filter((d) => measure !== 'checkout' || (d.checkoutAttempts ?? 0) > 0).map((d) => d.date)),
    measure,
  )
  const dateLabel = usePeriodLabel(step)
  const valueOf = (stats: PlayerStats) => {
    if (!x01) return fmtDec(stats.cricket.marksPerRound, 2)
    return measure === 'checkout' ? fmtPct(stats.checkout.rate) : fmtDec(stats.x01[measure], 2)
  }

  return (
    <section className={x01 ? 'lead' : ''}>
      <div className={`lead-figures ${pair ? 'lead-pair' : ''}`}>
        {players.map(({ name, stats }, i) => (
          <div key={i}>
            <span className={`lead-value fig ${i ? 'stat-other' : ''}`}>{valueOf(stats)}</span>
            <span className="muted">
              {pair ? `${name}, ` : ''}
              {x01 ? t(LABELS[measure]) : t('stats.cricketMpr')}
            </span>
            {x01 ? null : (
              <span className="small muted">
                {t('stats.cricketVisits', { visits: stats.cricket.visits, darts: stats.cricket.darts })}
              </span>
            )}
          </div>
        ))}
      </div>
      {x01 ? (
        <div className="lead-trend">
          <div className="lead-measure">
            <SegmentedControl
              ariaLabel={t('stats.measure')}
              value={measure}
              onChange={setChosen}
              options={[
                { value: 'average', label: t('stats.threeDart') },
                { value: 'first9', label: t('stats.first9') },
                ...(attempts ? [{ value: 'checkout' as const, label: t('stats.checkoutTitle') }] : []),
              ]}
            />
            {step === 'day' ? null : (
              <span className="small muted">{t(step === 'week' ? 'stats.trendWeeks' : 'stats.trendMonths')}</span>
            )}
          </div>
          <TrendLineChart
            title={t('stats.trendOf', { measure: t(LABELS[measure]) })}
            percent={measure === 'checkout'}
            dateLabel={dateLabel}
            series={players.map(({ name, stats }) => ({ name, points: trendPoints(stats.trend, measure, step) }))}
          />
        </div>
      ) : null}
    </section>
  )
}

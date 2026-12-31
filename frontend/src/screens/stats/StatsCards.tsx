import { useTranslation } from 'react-i18next'
import type { MatchStats } from '../../engine'
import { Dartboard } from '../../ui/Dartboard'
import { fmtDec, fmtInt, fmtPct, formatDartLabel, formatDoubleLabel } from '../../ui/format'
import { Card, StatTile } from '../../ui/primitives'
import '../StatsScreen.css'

/** Cards that look the same for all matches of a player and for a single one. */

type Checkout = MatchStats['checkout']

export function ComparedValue({ value, other = '–' }: { value: string; other?: string }) {
  return (
    <span className="compare-value">
      <span>{value}</span>
      <span className="compare-secondary">{other}</span>
    </span>
  )
}

export function CheckoutCard({ checkout, other }: { checkout: Checkout; other?: Checkout }) {
  const { t } = useTranslation()
  const pair = (format: (c: Checkout) => string) =>
    other ? <ComparedValue value={format(checkout)} other={format(other)} /> : format(checkout)

  return (
    <Card>
      <div className="stack">
        <h2 className="card-title">{t('stats.checkoutTitle')}</h2>

        <div className="grid-2">
          <StatTile
            label={t('stats.checkoutRate')}
            value={pair((c) => fmtPct(c.rate))}
            sub={t('stats.checkoutCoverage', { recorded: checkout.recordedVisits, relevant: checkout.relevantVisits })}
            highlight
          />
          <StatTile
            label={t('stats.checkoutHighest')}
            value={pair((c) => fmtInt(c.highest))}
            sub={`${t('stats.checkoutAverage')}: ${fmtDec(checkout.average, 1)}`}
          />
        </div>

        <div className="row-between muted" style={{ fontSize: 'var(--text-xs)' }}>
          <span>
            {t('stats.checkoutHits', { hits: checkout.recordedHits, attempts: checkout.recordedAttempts })}
          </span>
          <span>
            {t('stats.checkoutCount')}: {fmtInt(checkout.count)} · {t('stats.checkoutOver100')}:{' '}
            {fmtInt(checkout.over100)}
          </span>
        </div>

        <div className="stack-sm">
          <h3 className="field-label">{t('stats.doublesTitle')}</h3>
          {checkout.doubles.length === 0 ? (
            <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
              {t('stats.doublesEmpty')}
            </p>
          ) : (
            <div className="doubles-list">
              {checkout.doubles
                .slice()
                .sort((a, b) => b.attempts - a.attempts)
                .slice(0, 10)
                .map((d) => {
                  const rate = d.attempts > 0 ? d.hits / d.attempts : 0
                  return (
                    <div key={d.segment} className="double-row">
                      <span style={{ fontWeight: 700 }}>{formatDoubleLabel(d.segment)}</span>
                      <div className="bar-track" aria-hidden="true">
                        <div className="bar-fill" style={{ width: `${Math.round(rate * 100)}%` }} />
                      </div>
                      <span style={{ textAlign: 'right' }}>
                        {d.hits}/{d.attempts} ({fmtPct(rate, 0)})
                      </span>
                    </div>
                  )
                })}
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}

export function HeatmapCard({ darts }: { darts: Record<string, number> }) {
  const { t } = useTranslation()
  const total = Object.values(darts).reduce((a, b) => a + b, 0)
  const [top] = Object.entries(darts).sort((a, b) => b[1] - a[1])

  return (
    <Card>
      <div className="stack">
        <div className="row-between">
          <h2 className="card-title">{t('stats.heatmapTitle')}</h2>
          {total > 0 ? (
            <span className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
              {t('stats.heatmapTotal', { count: total })}
            </span>
          ) : null}
        </div>

        {!top ? (
          <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
            {t('stats.heatmapEmpty')}
          </p>
        ) : (
          <div className="stack-sm" style={{ alignItems: 'center' }}>
            <Dartboard heatmap={darts} maxWidth={320} />
            <p className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
              {t('stats.heatmapTop', { code: formatDartLabel(top[0]), count: top[1] })}
            </p>
          </div>
        )}
      </div>
    </Card>
  )
}

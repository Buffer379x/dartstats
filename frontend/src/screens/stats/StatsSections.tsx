import { useTranslation } from 'react-i18next'
import type { MatchStats } from '../../engine'
import { Dartboard } from '../../ui/Dartboard'
import { fmtDec, fmtInt, fmtPct, formatDoubleLabel } from '../../ui/format'
import { Section } from '../../ui/primitives'
import '../StatsScreen.css'

/** Parts that look the same for all matches of a player and for a single one. */

export interface StatLine {
  label: string
  value: string
  /** The same figure of the player compared with. */
  other?: string
  sub?: string
}

export function StatLines({
  lines,
  names,
}: {
  lines: StatLine[]
  /** Of both, for those who cannot see the colours. */
  names?: [string, string]
}) {
  const nameOf = (i: 0 | 1) => (names ? <span className="sr-only">{names[i]}: </span> : null)
  return (
    <dl className="stat-lines">
      {lines.map((line) => (
        <div key={line.label} className="stat-line">
          <dt>
            {line.label}
            {line.sub ? <span className="stat-sub">{line.sub}</span> : null}
          </dt>
          <dd className="fig fig-md">
            {line.other !== undefined ? nameOf(0) : null}
            {line.value}
          </dd>
          {line.other !== undefined ? <dd className="fig fig-md stat-other">{nameOf(1)}{line.other}</dd> : null}
        </div>
      ))}
    </dl>
  )
}

type Checkout = MatchStats['checkout']

export function CheckoutSection({
  checkout,
  other,
  names,
}: {
  checkout: Checkout
  other?: Checkout
  /** Of both, needed only with `other`. */
  names?: [string, string]
}) {
  const { t } = useTranslation()
  const line = (label: string, format: (c: Checkout) => string, sub?: string): StatLine => ({
    label,
    value: format(checkout),
    other: other && format(other),
    sub,
  })

  return (
    <Section title={t('stats.checkoutTitle')}>
      <StatLines
        names={names}
        lines={[
          line(
            t('stats.checkoutRate'),
            (c) => fmtPct(c.rate),
            checkout.recordedAttempts > 0
              ? t('stats.checkoutHits', { hits: checkout.recordedHits, attempts: checkout.recordedAttempts })
              : undefined,
          ),
          line(t('stats.checkoutHighest'), (c) => fmtInt(c.highest)),
          line(t('stats.checkoutAverage'), (c) => fmtDec(c.average, 1)),
          line(t('stats.checkoutCount'), (c) => fmtInt(c.count)),
          line(t('stats.checkoutOver100'), (c) => fmtInt(c.over100)),
        ]}
      />
      {(other ? [checkout, other] : [checkout]).map((c, i) =>
        c.relevantVisits > c.recordedVisits ? (
          <p key={i} className="small muted">
            {other && names ? `${names[i]}: ` : ''}
            {t('stats.checkoutCoverage', { recorded: c.recordedVisits, relevant: c.relevantVisits })}
          </p>
        ) : null,
      )}
    </Section>
  )
}

/** The doubles aimed at most. */
export function DoublesSection({ checkout }: { checkout: Checkout }) {
  const { t } = useTranslation()
  const doubles = checkout.doubles.toSorted((a, b) => b.attempts - a.attempts).slice(0, 10)
  return (
    <Section title={t('stats.doublesTitle')}>
      {doubles.length > 0 ? (
        <ul>
          {doubles.map((d) => (
            <li key={d.segment} className="double">
              <span className="fig fig-sm">{formatDoubleLabel(d.segment)}</span>
              <span className="double-track" aria-hidden="true">
                <span style={{ width: `${(d.hits / d.attempts) * 100}%` }} />
              </span>
              <span className="double-rate">
                {d.hits}/{d.attempts} ({fmtPct(d.attempts > 0 ? d.hits / d.attempts : null, 0)})
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">{t('stats.doublesEmpty')}</p>
      )}
    </Section>
  )
}

export function HeatmapSection({ darts }: { darts: Record<string, number> }) {
  const { t } = useTranslation()
  const total = Object.values(darts).reduce((a, b) => a + b, 0)
  return (
    <Section
      title={t('stats.heatmapTitle')}
      aside={total > 0 ? <span className="small muted">{t('stats.heatmapTotal', { count: total })}</span> : null}
    >
      {total > 0 ? (
        <div className="heatmap">
          <Dartboard heatmap={darts} maxWidth={360} />
        </div>
      ) : (
        <p className="small muted">{t('stats.heatmapEmpty')}</p>
      )}
    </Section>
  )
}

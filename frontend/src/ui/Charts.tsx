import { useState, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { fmtDate, fmtDec, fmtInt, fmtShortDate, NULL_DISPLAY } from './format'
import { useWidth } from './useWidth'
import './Charts.css'

export interface TrendPoint {
  date: string
  average: number | null
  darts: number
  matches: number
}

/** The first series is always the player looked at, the second the one compared with. */
const COLORS = ['var(--chart-1)', 'var(--chart-2)']

function Legend({ names }: { names: string[] }) {
  if (names.length < 2) return null
  return (
    <div className="chart-legend" aria-hidden="true">
      {names.map((name, i) => (
        <span key={i} className="chart-key" style={{ '--key': COLORS[i] } as React.CSSProperties}>
          {name}
        </span>
      ))}
    </div>
  )
}

/** Stays inside the chart: left of the pointer in its right half. */
function Tip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const style = x > width / 2 ? { right: width - x + 12 } : { left: x + 12 }
  return (
    <div className="chart-tip" style={style}>
      {children}
    </div>
  )
}

export function TrendLineChart({
  title,
  series,
  compact = false,
  digits = 2,
}: {
  title: string
  series: { name: string; points: TrendPoint[] }[]
  digits?: number
  /** Only the line, for a place where the exact course does not matter. */
  compact?: boolean
}) {
  const { t } = useTranslation()
  const [ref, width] = useWidth(560)
  const [hover, setHover] = useState<number | null>(null)

  const lines = series.map((s) => ({
    ...s,
    valid: s.points.filter((p): p is TrendPoint & { average: number } => p.average !== null),
  }))
  const dates = [...new Set(lines.flatMap((s) => s.valid.map((p) => p.date)))].sort()
  const values = lines.flatMap((s) => s.valid.map((p) => p.average))

  if (dates.length === 0) return <p className="muted small">{t('stats.trendEmpty')}</p>

  const height = compact ? 88 : 208
  const pad = compact ? { top: 8, right: 6, bottom: 8, left: 6 } : { top: 10, right: 12, bottom: 26, left: 34 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const range = Math.max(...values) - Math.min(...values)
  const step = [10, 20, 50, 100, 200, 500].find((size) => range / size <= 4) ?? 1000
  const yMin = compact ? Math.min(...values) - 1 : Math.max(0, Math.floor((Math.min(...values) - 2) / step) * step)
  const yMax = compact ? Math.max(...values) + 1 : Math.max(yMin + step, Math.ceil((Math.max(...values) + 2) / step) * step)
  // As far apart as the days are, so that a break looks like one.
  const days = dates.map((date) => Date.parse(date) / 86_400_000)
  const span = days[days.length - 1] - days[0]
  const xOf = (day: number) => pad.left + (span === 0 ? innerW / 2 : ((day - days[0]) / span) * innerW)
  const xAt = (i: number) => xOf(days[i])
  const yOf = (value: number) => pad.top + innerH - ((value - yMin) / (yMax - yMin)) * innerH

  const yTicks = compact ? [] : Array.from({ length: Math.round((yMax - yMin) / step) + 1 }, (_, i) => yMin + i * step)
  const parts = Math.min(span, innerW > 420 ? 4 : 2)
  const xTicks = compact ? [] : Array.from({ length: parts + 1 }, (_, i) => Math.round(days[0] + (parts && (i / parts) * span)))

  const follow = (e: PointerEvent<SVGSVGElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left
    setHover(days.reduce((best, _, i) => (Math.abs(xAt(i) - x) < Math.abs(xAt(best) - x) ? i : best), 0))
  }

  return (
    <div>
      <Legend names={series.map((s) => s.name)} />
      <div className="chart" ref={ref}>
        <svg
          className="chart-svg"
          height={height}
          role="img"
          aria-label={title}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setHover(null)}
        >
          <rect width={width} height={height} fill="transparent" />
          {yTicks.map((tick) => (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={yOf(tick)} y2={yOf(tick)} className="chart-grid" />
              <text x={pad.left - 8} y={yOf(tick) + 4} textAnchor="end" className="chart-text">
                {fmtDec(tick, 0)}
              </text>
            </g>
          ))}
          {xTicks.map((day, i) => (
            <text
              key={day}
              x={xOf(day)}
              y={height - 6}
              textAnchor={parts > 0 && i === parts ? 'end' : parts > 0 && i === 0 ? 'start' : 'middle'}
              className="chart-text"
            >
              {fmtShortDate(new Date(day * 86_400_000).toISOString().slice(0, 10))}
            </text>
          ))}
          {hover !== null ? (
            <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.top} y2={pad.top + innerH} className="chart-cross" />
          ) : null}
          {lines.map((s, n) => (
            <g key={n}>
              <path
                d={s.valid.map((p, i) => `${i ? 'L' : 'M'}${xAt(dates.indexOf(p.date)).toFixed(1)} ${yOf(p.average).toFixed(1)}`).join('')}
                fill="none"
                stroke={COLORS[n]}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {s.valid.map((p, i) => {
                const at = dates.indexOf(p.date)
                // With many days only the last one and the one looked at are marked.
                if (hover !== at && i !== s.valid.length - 1 && (compact || dates.length > 14)) return null
                return <circle key={p.date} cx={xAt(at)} cy={yOf(p.average)} r={5} fill={COLORS[n]} className="chart-point" />
              })}
            </g>
          ))}
        </svg>
        {hover !== null ? (
          <Tip x={xAt(hover)} width={width}>
            <div>{fmtDate(dates[hover])}</div>
            {lines.map((s, n) => {
              const point = s.valid.find((p) => p.date === dates[hover])
              if (!point) return null
              return (
                <div key={n}>
                  {lines.length > 1 ? `${s.name}: ` : ''}
                  <b>{fmtDec(point.average, digits)}</b>
                </div>
              )
            })}
          </Tip>
        ) : null}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>{t('stats.date')}</th>
            {series.map((s, n) => (
              <th key={n}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dates.map((date) => (
            <tr key={date}>
              <td>{fmtShortDate(date)}</td>
              {lines.map((s, n) => (
                <td key={n}>{fmtDec(s.valid.find((p) => p.date === date)?.average ?? null, digits)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export interface RangeBucket {
  from: number
  to: number
  count: number
}

const rangeLabel = (r: RangeBucket) => (r.from === r.to ? String(r.from) : `${r.from}–${r.to}`)

/** A bar growing from the baseline, rounded only at its end. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, h, w / 2)
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`
}

/** Shares of all visits, so that two players with a different number of games can be compared. */
export function RangeBarChart({ title, series }: { title: string; series: { name: string; ranges: RangeBucket[] }[] }) {
  const { t } = useTranslation()
  const [ref, width] = useWidth(560)
  const [hover, setHover] = useState<number | null>(null)
  const buckets = series[0]?.ranges ?? []
  const totals = series.map((s) => s.ranges.reduce((sum, r) => sum + r.count, 0))

  if (buckets.length === 0 || totals.every((n) => n === 0)) return <p className="muted small">{t('stats.rangesEmpty')}</p>

  const height = 208
  const pad = { top: 20, bottom: 26 }
  const innerH = height - pad.top - pad.bottom
  const shareOf = (s: number, i: number) => (totals[s] ? (series[s].ranges[i]?.count ?? 0) / totals[s] : 0)
  const top = Math.max(...series.flatMap((_, s) => buckets.map((_, i) => shareOf(s, i))))
  const groupW = width / buckets.length
  const gap = 2
  const barW = Math.min(series.length > 1 ? 18 : 28, (groupW - 10 - gap * (series.length - 1)) / series.length)
  const groupX = (i: number) => groupW * i + (groupW - series.length * barW - (series.length - 1) * gap) / 2

  return (
    <div>
      <Legend names={series.map((s) => s.name)} />
      <div className="chart" ref={ref}>
        <svg className="chart-svg" height={height} role="img" aria-label={title} onPointerLeave={() => setHover(null)}>
          <line x1={0} x2={width} y1={pad.top + innerH + 0.5} y2={pad.top + innerH + 0.5} className="chart-cross" />
          {buckets.map((bucket, i) => (
            <g key={bucket.from} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
              <rect x={groupW * i} width={groupW} height={height} fill="transparent" />
              {series.map((s, n) => {
                const count = s.ranges[i]?.count ?? 0
                const h = Math.max(count > 0 ? 2 : 0, (shareOf(n, i) / top) * innerH)
                const x = groupX(i) + n * (barW + gap)
                return (
                  <g key={n}>
                    {count > 0 ? <path d={barPath(x, pad.top + innerH - h, barW, h)} fill={COLORS[n]} /> : null}
                    {series.length === 1 && count > 0 ? (
                      <text x={x + barW / 2} y={pad.top + innerH - h - 6} textAnchor="middle" className="chart-text">
                        {fmtInt(count)}
                      </text>
                    ) : null}
                  </g>
                )
              })}
              <text x={groupW * (i + 0.5)} y={height - 6} textAnchor="middle" className="chart-text">
                {groupW < 48 ? (bucket.from === bucket.to ? bucket.from : `${bucket.from}+`) : rangeLabel(bucket)}
              </text>
            </g>
          ))}
        </svg>
        {hover !== null ? (
          <Tip x={groupW * (hover + 0.5)} width={width}>
            <div>{rangeLabel(buckets[hover])}</div>
            {series.map((s, n) => (
              <div key={n}>
                {series.length > 1 ? `${s.name}: ` : ''}
                {totals[n] > 0 ? (
                  <>
                    <b>{fmtInt(s.ranges[hover]?.count ?? 0)}</b> ({fmtInt(shareOf(n, hover) * 100)} %)
                  </>
                ) : (
                  NULL_DISPLAY
                )}
              </div>
            ))}
          </Tip>
        ) : null}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>{t('stats.points')}</th>
            {series.map((s, n) => (
              <th key={n}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {buckets.map((b, i) => (
            <tr key={b.from}>
              <td>{rangeLabel(b)}</td>
              {series.map((s, n) => (
                <td key={n}>{totals[n] > 0 ? fmtInt(s.ranges[i]?.count ?? 0) : NULL_DISPLAY}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

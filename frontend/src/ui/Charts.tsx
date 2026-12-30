import { useTranslation } from 'react-i18next'
import { fmtDec, fmtInt, fmtShortDate } from './format'
import './Charts.css'

export interface TrendPoint {
  date: string
  average: number | null
  darts: number
  matches: number
}

export function TrendLineChart({
  title,
  series,
}: {
  title: string
  series: { name: string; colorVar: string; points: TrendPoint[] }[]
}) {
  const { t } = useTranslation()
  const nonEmpty = series.map((s) => ({
    ...s,
    valid: s.points.filter((p): p is TrendPoint & { average: number } => p.average !== null),
  }))

  const allDates = [...new Set(nonEmpty.flatMap((s) => s.valid.map((p) => p.date)))].sort()
  const allValues = nonEmpty.flatMap((s) => s.valid.map((p) => p.average))

  if (allDates.length === 0 || allValues.length === 0) {
    return <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>{t('stats.trendEmpty')}</p>
  }

  const width = 560
  const height = 210
  const pad = { top: 16, right: 16, bottom: 28, left: 40 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom

  const minRaw = Math.min(...allValues)
  const maxRaw = Math.max(...allValues)
  const yMin = Math.max(0, Math.floor((minRaw - 5) / 10) * 10)
  const yMax = Math.max(yMin + 10, Math.ceil((maxRaw + 5) / 10) * 10)

  const xOf = (date: string) => {
    if (allDates.length === 1) return pad.left + innerW / 2
    const idx = allDates.indexOf(date)
    return pad.left + (idx / (allDates.length - 1)) * innerW
  }
  const yOf = (val: number) => pad.top + innerH - ((val - yMin) / (yMax - yMin)) * innerH

  const yTicks = [yMin, yMin + (yMax - yMin) / 2, yMax]
  const xTickIndices =
    allDates.length <= 5
      ? allDates.map((_, i) => i)
      : [0, Math.floor(allDates.length / 2), allDates.length - 1]

  return (
    <div className="chart-wrap">
      {series.length > 1 ? (
        <div className="chart-legend">
          {series.map((s) => (
            <span key={s.name} className="chart-legend-item">
              <span className="chart-swatch" style={{ background: `var(${s.colorVar})` }} />
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img" aria-label={title}>
        <title>{title}</title>
        {yTicks.map((tick) => {
          const y = yOf(tick)
          return (
            <g key={tick}>
              <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} className="chart-grid" />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="chart-axis-text">
                {fmtDec(tick, 0)}
              </text>
            </g>
          )
        })}

        {xTickIndices.map((idx) => {
          const date = allDates[idx]
          return (
            <text key={date} x={xOf(date)} y={height - 6} textAnchor="middle" className="chart-axis-text">
              {fmtShortDate(date)}
            </text>
          )
        })}

        {nonEmpty.map((s) => {
          const path = s.valid
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(p.date).toFixed(1)} ${yOf(p.average).toFixed(1)}`)
            .join(' ')
          return (
            <g key={s.name}>
              {s.valid.length > 1 ? (
                <path
                  d={path}
                  fill="none"
                  stroke={`var(${s.colorVar})`}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
              {s.valid.map((p) => (
                <circle
                  key={`${s.name}-${p.date}`}
                  cx={xOf(p.date)}
                  cy={yOf(p.average)}
                  r={s.valid.length > 25 ? 2.8 : 4}
                  fill={`var(${s.colorVar})`}
                >
                  <title>{`${s.name} · ${fmtShortDate(p.date)}: ${fmtDec(p.average, 2)}`}</title>
                </circle>
              ))}
            </g>
          )
        })}
      </svg>

      {/* Screen-reader text alternative */}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>Date</th>
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {allDates.map((date) => (
            <tr key={date}>
              <td>{fmtShortDate(date)}</td>
              {nonEmpty.map((s) => {
                const pt = s.valid.find((p) => p.date === date)
                return <td key={s.name}>{fmtDec(pt?.average ?? null, 2)}</td>
              })}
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

export function RangeBarChart({
  title,
  series,
}: {
  title: string
  series: { name: string; colorVar: string; ranges: RangeBucket[] }[]
}) {
  const { t } = useTranslation()
  const buckets = series[0]?.ranges ?? []
  const totalCount = series.reduce((sum, s) => sum + s.ranges.reduce((a, b) => a + b.count, 0), 0)

  if (buckets.length === 0 || totalCount === 0) {
    return <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>{t('stats.rangesEmpty')}</p>
  }

  const width = 560
  const height = 200
  const pad = { top: 20, right: 12, bottom: 28, left: 38 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom

  const maxCount = Math.max(1, ...series.flatMap((s) => s.ranges.map((r) => r.count)))
  const groupW = innerW / buckets.length
  const barGap = 4
  const barW = Math.min(36, (groupW - 14 - barGap * (series.length - 1)) / series.length)

  const labelOf = (r: RangeBucket) => (r.from === r.to ? String(r.from) : `${r.from}–${r.to}`)

  return (
    <div className="chart-wrap">
      {series.length > 1 ? (
        <div className="chart-legend">
          {series.map((s) => (
            <span key={s.name} className="chart-legend-item">
              <span className="chart-swatch" style={{ background: `var(${s.colorVar})` }} />
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img" aria-label={title}>
        <title>{title}</title>
        {[0, 0.5, 1].map((ratio) => {
          const val = Math.round(maxCount * ratio)
          const y = pad.top + innerH * (1 - ratio)
          return (
            <g key={ratio}>
              <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} className="chart-grid" />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="chart-axis-text">
                {fmtInt(val)}
              </text>
            </g>
          )
        })}

        {buckets.map((bucket, bIdx) => {
          const groupCenter = pad.left + groupW * bIdx + groupW / 2
          const totalBarsW = series.length * barW + (series.length - 1) * barGap
          const startX = groupCenter - totalBarsW / 2

          return (
            <g key={labelOf(bucket)}>
              {series.map((s, sIdx) => {
                const count = s.ranges[bIdx]?.count ?? 0
                const barH = (count / maxCount) * innerH
                const x = startX + sIdx * (barW + barGap)
                const y = pad.top + innerH - barH
                return (
                  <g key={s.name}>
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={Math.max(count > 0 ? 2 : 0, barH)}
                      rx={4}
                      fill={`var(${s.colorVar})`}
                    >
                      <title>{`${s.name} · ${labelOf(bucket)}: ${fmtInt(count)}`}</title>
                    </rect>
                    {count > 0 ? (
                      <text x={x + barW / 2} y={y - 5} textAnchor="middle" className="chart-axis-text">
                        {fmtInt(count)}
                      </text>
                    ) : null}
                  </g>
                )
              })}
              <text x={groupCenter} y={height - 6} textAnchor="middle" className="chart-axis-text">
                {labelOf(bucket)}
              </text>
            </g>
          )
        })}
      </svg>

      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>Range</th>
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {buckets.map((b, i) => (
            <tr key={labelOf(b)}>
              <td>{labelOf(b)}</td>
              {series.map((s) => (
                <td key={s.name}>{fmtInt(s.ranges[i]?.count ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

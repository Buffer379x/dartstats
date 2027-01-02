import { useState, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { fmtDate, fmtDec, fmtInt, fmtMonth, fmtPct, fmtShortDate, NULL_DISPLAY } from './format'
import { useArrowKeys } from './useArrowKeys'
import { useWidth } from './useWidth'
import './Charts.css'

export interface TrendPoint {
  date: string
  value: number | null
  /** What the value is based on, shown next to it. */
  note?: string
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
  percent = false,
  dateLabel = fmtDate,
}: {
  title: string
  series: { name: string; points: TrendPoint[] }[]
  digits?: number
  /** Values are shares from 0 to 1. */
  percent?: boolean
  /** Where a point stands for more than one day. */
  dateLabel?: (date: string) => string
  /** Only the line, for a place where the exact course does not matter. */
  compact?: boolean
}) {
  const { t } = useTranslation()
  const [ref, width] = useWidth(560)
  const [hoverDate, setHover] = useState<string | null>(null)

  const scale = percent ? 100 : 1
  const format = (value: number | null) => (percent ? fmtPct(value === null ? null : value / 100) : fmtDec(value, digits))
  const lines = series.map((s) => ({
    ...s,
    valid: s.points.flatMap((p) => (p.value === null ? [] : [{ ...p, value: p.value * scale }])),
  }))
  const dates = [...new Set(lines.flatMap((s) => s.valid.map((p) => p.date)))].sort()
  // By its date, because other data can arrive below a resting pointer.
  const hover = hoverDate !== null && dates.includes(hoverDate) ? dates.indexOf(hoverDate) : null
  const keys = useArrowKeys(dates.length, hover, (i) => setHover(i === null ? null : dates[i]))
  const values = lines.flatMap((s) => s.valid.map((p) => p.value))

  if (dates.length === 0) return <p className="muted small">{t('stats.trendEmpty')}</p>

  const height = compact ? 88 : 208
  const pad = compact ? { top: 8, right: 6, bottom: 8, left: 6 } : { top: 10, right: 12, bottom: 26, left: 34 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const range = Math.max(...values) - Math.min(...values)
  const step = [10, 20, 50, 100, 200, 500].find((size) => range / size <= 4) ?? 1000
  const yMin = compact ? Math.min(...values) - 1 : Math.max(0, Math.floor((Math.min(...values) - 2) / step) * step)
  const yTop = compact ? Math.max(...values) + 1 : Math.max(yMin + step, Math.ceil((Math.max(...values) + 2) / step) * step)
  const yMax = percent && !compact ? Math.min(100, yTop) : yTop
  // As far apart as the days are, so that a break looks like one.
  const days = dates.map((date) => Date.parse(date) / 86_400_000)
  const span = days[days.length - 1] - days[0]
  const xOf = (day: number) => pad.left + (span === 0 ? innerW / 2 : ((day - days[0]) / span) * innerW)
  const xAt = (i: number) => xOf(days[i])
  const yOf = (value: number) => pad.top + innerH - ((value - yMin) / (yMax - yMin)) * innerH

  const yTicks = compact ? [] : Array.from({ length: Math.floor((yMax - yMin) / step) + 1 }, (_, i) => yMin + i * step)
  const parts = Math.min(span, innerW > 420 ? 4 : 2)
  const xTicks = compact ? [] : Array.from({ length: parts + 1 }, (_, i) => Math.round(days[0] + (parts && (i / parts) * span)))

  const follow = (e: PointerEvent<SVGSVGElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left
    setHover(dates[days.reduce((best, _, i) => (Math.abs(xAt(i) - x) < Math.abs(xAt(best) - x) ? i : best), 0)])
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
          {...keys}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setHover(null)}
        >
          <rect width={width} height={height} fill="transparent" />
          {yTicks.map((tick) => (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={yOf(tick)} y2={yOf(tick)} className="chart-grid" />
              <text x={pad.left - 8} y={yOf(tick) + 4} textAnchor="end" className="chart-text">
                {percent ? fmtPct(tick / 100, 0) : fmtDec(tick, 0)}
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
              {(span > 366 ? fmtMonth : fmtShortDate)(new Date(day * 86_400_000).toISOString().slice(0, 10))}
            </text>
          ))}
          {hover !== null ? (
            <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.top} y2={pad.top + innerH} className="chart-cross" />
          ) : null}
          {lines.map((s, n) => (
            <g key={n}>
              <path
                d={s.valid.map((p, i) => `${i ? 'L' : 'M'}${xAt(dates.indexOf(p.date)).toFixed(1)} ${yOf(p.value).toFixed(1)}`).join('')}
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
                return <circle key={p.date} cx={xAt(at)} cy={yOf(p.value)} r={5} fill={COLORS[n]} className="chart-point" />
              })}
            </g>
          ))}
        </svg>
        {hover !== null ? (
          <Tip x={xAt(hover)} width={width}>
            <div>{dateLabel(dates[hover])}</div>
            {lines.map((s, n) => {
              const point = s.valid.find((p) => p.date === dates[hover])
              if (!point) return null
              return (
                <div key={n}>
                  {lines.length > 1 ? `${s.name}: ` : ''}
                  <b>{format(point.value)}</b>
                  {point.note ? ` (${point.note})` : ''}
                </div>
              )
            })}
          </Tip>
        ) : null}
      </div>
      <div className="sr-only">
        <table>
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
                <td>{dateLabel(date)}</td>
                {lines.map((s, n) => {
                  const point = s.valid.find((p) => p.date === date)
                  return (
                    <td key={n}>
                      {format(point?.value ?? null)}
                      {point?.note ? ` (${point.note})` : ''}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Six players can be told apart by colour, from the third on by the strokes of the line as well. */
const STROKES = [undefined, undefined, '7 5', '2 5', '11 4 2 4', '4 3']
const lineOf = (n: number) =>
  n < STROKES.length ? { stroke: `var(--chart-${n + 1})`, strokeDasharray: STROKES[n] } : { stroke: 'var(--text-muted)', strokeDasharray: '1 4' }

/** How the points of everybody came together, visit by visit. Each name shows and hides its line. */
export function CourseChart({
  title,
  series,
  goal = null,
  roundLabel,
  note,
}: {
  title: string
  /** Before the first visit and after each one. */
  series: { name: string; points: readonly number[] }[]
  /** What has to be reached. */
  goal?: number | null
  roundLabel: (round: number) => string
  /** What belongs to a number of points, shown next to it. */
  note?: (points: number) => string
}) {
  const { t } = useTranslation()
  const [ref, width] = useWidth(560)
  const [hoverRound, setHover] = useState<number | null>(null)
  const [hidden, setHidden] = useState<readonly number[]>([])
  const rounds = Math.max(...series.map((s) => s.points.length))
  const hover = hoverRound !== null && hoverRound < rounds ? hoverRound : null
  const keys = useArrowKeys(rounds, hover, setHover)
  const shown = series.map((s, n) => ({ ...s, n })).filter(({ n }) => !hidden.includes(n))

  const height = 232
  const values = series.flatMap((s) => s.points)
  const top = Math.max(goal ?? 1, ...values)
  const low = Math.min(0, ...values)
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((size) => (top - low) / size <= 5) ?? 1000
  const yMin = Math.floor(low / step) * step
  const yMax = goal === null ? Math.ceil(top / step) * step : top
  const pad = { top: 12, right: 12, bottom: 26, left: 14 + 7 * fmtInt(yMax).length }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const xAt = (round: number) => pad.left + (rounds === 1 ? 0 : (round / (rounds - 1)) * innerW)
  const yOf = (points: number) => pad.top + innerH - ((points - yMin) / (yMax - yMin)) * innerH
  // The goal has its own line, and a figure needs room below it.
  const ticks = Array.from({ length: Math.floor((yMax - yMin) / step) + 1 }, (_, i) => yMin + i * step).filter(
    (tick) => goal === null || yOf(tick) - yOf(goal) >= 16,
  )
  const every = [1, 2, 5, 10, 20, 50, 100].find((n) => (rounds - 1) / n <= (innerW > 420 ? 10 : 6)) ?? 200
  const marks = Array.from({ length: Math.floor((rounds - 1) / every) + 1 }, (_, i) => i * every)

  const follow = (e: PointerEvent<SVGSVGElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left
    setHover(Math.max(0, Math.min(rounds - 1, Math.round(((x - pad.left) / innerW) * (rounds - 1)))))
  }

  return (
    <div>
      {series.length > 1 ? (
        <div className="course-names" role="group" aria-label={t('stats.courseLines')}>
          {series.map((s, n) => (
            <button
              key={n}
              type="button"
              className="course-name"
              aria-pressed={!hidden.includes(n)}
              // One line always stays.
              disabled={shown.length === 1 && shown[0].n === n}
              onClick={() => setHidden(hidden.includes(n) ? hidden.filter((other) => other !== n) : [...hidden, n])}
            >
              <svg width={22} height={4} aria-hidden="true">
                <line x1={1} x2={21} y1={2} y2={2} strokeWidth={3} {...lineOf(n)} />
              </svg>
              <span className="truncate">{s.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="chart" ref={ref}>
        <svg
          className="chart-svg"
          height={height}
          role="img"
          aria-label={title}
          {...keys}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setHover(null)}
        >
          <rect width={width} height={height} fill="transparent" />
          {[...ticks, ...(goal === null ? [] : [goal])].map((tick) => (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={yOf(tick)} y2={yOf(tick)} className={tick === goal ? 'chart-goal' : 'chart-grid'} />
              <text x={pad.left - 8} y={yOf(tick) + 4} textAnchor="end" className="chart-text">
                {fmtInt(tick)}
              </text>
            </g>
          ))}
          {marks.map((round) => (
            <text key={round} x={xAt(round)} y={height - 6} textAnchor="middle" className="chart-text">
              {round}
            </text>
          ))}
          {hover !== null ? <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.top} y2={pad.top + innerH} className="chart-cross" /> : null}
          {shown.map(({ n, points }) => (
            <g key={n}>
              <path
                d={points.map((value, round) => `${round ? 'L' : 'M'}${xAt(round).toFixed(1)} ${yOf(value).toFixed(1)}`).join('')}
                fill="none"
                strokeWidth={2}
                strokeLinejoin="round"
                {...lineOf(n)}
              />
              {points.map((value, round) =>
                round === hover || round === points.length - 1 ? (
                  <circle key={round} cx={xAt(round)} cy={yOf(value)} r={5} fill={lineOf(n).stroke} className="chart-point" />
                ) : null,
              )}
            </g>
          ))}
        </svg>
        {hover !== null ? (
          <Tip x={xAt(hover)} width={width}>
            <div>{roundLabel(hover)}</div>
            {shown.map(({ n, name, points }) =>
              hover < points.length ? (
                <div key={n} className="course-value">
                  {series.length > 1 ? <span className="truncate">{name}</span> : null}
                  <b>{fmtInt(points[hover])}</b>
                  {note ? <span>{note(points[hover])}</span> : null}
                </div>
              ) : null,
            )}
          </Tip>
        ) : null}
      </div>
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <td />
              {series.map((s, n) => (
                <th key={n}>{s.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rounds }, (_, round) => (
              <tr key={round}>
                <th>{roundLabel(round)}</th>
                {series.map((s, n) => (
                  <td key={n}>{round < s.points.length ? [fmtInt(s.points[round]), note?.(s.points[round])].filter(Boolean).join(', ') : NULL_DISPLAY}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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

/** An amount for each of several periods in a row, empty ones included. */
export function PeriodBarChart({
  title,
  amountTitle,
  periods,
  dateLabel,
  axisLabel,
}: {
  title: string
  /** Heading of the amounts in the table for screen readers. */
  amountTitle: string
  periods: { date: string; amount: number; note: string }[]
  dateLabel: (date: string) => string
  /** Shorter, below the bars. */
  axisLabel: (date: string) => string
}) {
  const { t } = useTranslation()
  const [ref, width] = useWidth(560)
  const [hoverDate, setHover] = useState<string | null>(null)
  const at = periods.findIndex((p) => p.date === hoverDate)
  const hover = at < 0 ? null : at
  const keys = useArrowKeys(periods.length, hover, (i) => setHover(i === null ? null : periods[i].date))

  const height = 148
  const pad = { top: 10, right: 0, bottom: 26, left: 34 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const top = Math.max(...periods.map((p) => p.amount), 1)
  const step = [5, 10, 15, 30, 60, 120, 300, 600, 1200].find((size) => top / size <= 3) ?? 3000
  const yMax = Math.ceil(top / step) * step
  const yOf = (amount: number) => pad.top + innerH - (amount / yMax) * innerH
  const groupW = innerW / periods.length
  const barW = Math.max(1, Math.min(28, groupW - 2))
  const middle = (i: number) => pad.left + groupW * (i + 0.5)
  const edges = [...new Set([0, periods.length - 1])]

  return (
    <div>
      <div className="chart" ref={ref}>
        <svg className="chart-svg" height={height} role="img" aria-label={title} {...keys} onPointerLeave={() => setHover(null)}>
          {Array.from({ length: yMax / step + 1 }, (_, i) => i * step).map((tick) => (
            <g key={tick}>
              <line x1={pad.left} x2={width} y1={yOf(tick)} y2={yOf(tick)} className={tick ? 'chart-grid' : 'chart-cross'} />
              <text x={pad.left - 8} y={yOf(tick) + 4} textAnchor="end" className="chart-text">
                {fmtInt(tick)}
              </text>
            </g>
          ))}
          {periods.map((p, i) => {
            const h = p.amount > 0 ? Math.max(2, pad.top + innerH - yOf(p.amount)) : 0
            return (
              <g key={p.date} onPointerEnter={() => setHover(p.date)} onPointerDown={() => setHover(p.date)}>
                <rect x={pad.left + groupW * i} width={groupW} height={height} fill="transparent" />
                {h > 0 ? <path d={barPath(middle(i) - barW / 2, pad.top + innerH - h, barW, h)} fill={COLORS[0]} /> : null}
              </g>
            )
          })}
          {edges.map((i) => (
            <text
              key={i}
              x={edges.length === 1 ? middle(i) : i === 0 ? pad.left : width}
              y={height - 6}
              textAnchor={edges.length === 1 ? 'middle' : i === 0 ? 'start' : 'end'}
              className="chart-text"
            >
              {axisLabel(periods[i].date)}
            </text>
          ))}
        </svg>
        {hover !== null ? (
          <Tip x={middle(hover)} width={width}>
            <div>{dateLabel(periods[hover].date)}</div>
            <b>{periods[hover].note}</b>
          </Tip>
        ) : null}
      </div>
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th>{t('stats.date')}</th>
              <th>{amountTitle}</th>
            </tr>
          </thead>
          <tbody>
            {periods.map((p) => (
              <tr key={p.date}>
                <td>{dateLabel(p.date)}</td>
                <td>{p.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Shares of all visits, so that two players with a different number of games can be compared. */
export function RangeBarChart({ title, series }: { title: string; series: { name: string; ranges: RangeBucket[] }[] }) {
  const { t } = useTranslation()
  const [ref, width] = useWidth(560)
  const [hover, setHover] = useState<number | null>(null)
  const buckets = series[0]?.ranges ?? []
  const keys = useArrowKeys(buckets.length, hover, setHover)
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
        <svg className="chart-svg" height={height} role="img" aria-label={title} {...keys} onPointerLeave={() => setHover(null)}>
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
                {groupW < 62 ? (bucket.from === bucket.to ? bucket.from : `${bucket.from}+`) : rangeLabel(bucket)}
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
      <div className="sr-only">
        <table>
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
    </div>
  )
}

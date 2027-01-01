import type { PlayerStats } from '../../api/types'
import type { TrendPoint } from '../../ui/Charts'

/** Development over time: days added up to weeks or months where single days say too little. */

export type Measure = 'average' | 'first9' | 'checkout'
export type Step = 'day' | 'week' | 'month'

const DAY = 86_400_000
const time = (date: string) => Date.parse(`${date}T00:00:00Z`)
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** First day of the period a day belongs to. Weeks start on Monday. */
export function periodOf(date: string, step: Step): string {
  if (step === 'day') return date
  if (step === 'month') return `${date.slice(0, 7)}-01`
  const ms = time(date)
  return dateOf(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY)
}

function next(date: string, step: Step): string {
  const ms = time(date)
  if (step !== 'month') return dateOf(ms + (step === 'week' ? 7 : 1) * DAY)
  const day = new Date(ms)
  return dateOf(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1))
}

/** `days`, `weeks`: how many days may lie between the first and the last one before they are added up. */
function stepFor(dates: string[], days: number, weeks: number): Step {
  if (dates.length === 0) return 'day'
  const all = dates.map(time)
  const span = (Math.max(...all) - Math.min(...all)) / DAY
  return span <= days ? 'day' : span <= weeks ? 'week' : 'month'
}

/** A day brings only a handful of darts at a double, so the checkout rate needs longer periods. */
export const trendStep = (dates: string[], measure: Measure): Step =>
  measure === 'checkout' ? stepFor(dates, 13, 183) : stepFor(dates, 92, 550)

export const trainingStep = (dates: string[]): Step => stepFor(dates, 20, 210)

export function trendPoints(trend: PlayerStats['trend'], measure: Measure, step: Step): TrendPoint[] {
  const periods = new Map<string, { sum: number; weight: number }>()
  for (const day of trend) {
    const [sum, weight] =
      measure === 'checkout'
        ? [day.checkoutHits ?? 0, day.checkoutAttempts ?? 0]
        : measure === 'first9'
          ? [(day.first9 ?? 0) * day.first9Darts, day.first9Darts]
          : [(day.average ?? 0) * day.darts, day.darts]
    const date = periodOf(day.date, step)
    const known = periods.get(date) ?? { sum: 0, weight: 0 }
    periods.set(date, { sum: known.sum + sum, weight: known.weight + weight })
  }
  return [...periods].map(([date, p]) => ({
    date,
    value: p.weight > 0 ? p.sum / p.weight : null,
    note: measure === 'checkout' && p.weight > 0 ? `${p.sum}/${p.weight}` : undefined,
  }))
}

/** From the first to the last period with training. Those without any stay visible as gaps. */
export function trainingPeriods(days: PlayerStats['training']['days'], step: Step): PlayerStats['training']['days'] {
  const periods = new Map<string, PlayerStats['training']['days'][number]>()
  const sorted = days.toSorted((a, b) => a.date.localeCompare(b.date))
  if (sorted.length === 0) return []
  const last = periodOf(sorted.at(-1)!.date, step)
  for (let date = periodOf(sorted[0].date, step); date <= last; date = next(date, step)) {
    periods.set(date, { date, sessions: 0, minutes: 0 })
  }
  for (const day of sorted) {
    const period = periods.get(periodOf(day.date, step))!
    period.sessions += day.sessions
    period.minutes += day.minutes
  }
  return [...periods.values()]
}

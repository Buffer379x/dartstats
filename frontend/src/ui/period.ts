import i18n from '../i18n'
import { dayEnd, dayOf, dayStart } from './dates'
import { fmtRange } from './format'

export const PRESETS = ['today', '7d', '30d', 'month', 'lastMonth', 'year', 'all'] as const
export type Preset = (typeof PRESETS)[number]

/** A stretch of days: one that moves with today, or two days somebody has chosen. */
export type Period = { preset: Preset } | { preset: 'custom'; from: string; to: string }

const LABELS = {
  today: 'stats.rangeToday',
  '7d': 'stats.range7d',
  '30d': 'stats.range30d',
  month: 'stats.rangeMonth',
  lastMonth: 'stats.rangeLastMonth',
  year: 'stats.rangeYear',
  all: 'stats.rangeAll',
} as const

export const presetLabel = (preset: Preset): string => i18n.t(LABELS[preset])

/** First and last day. Without a last one it reaches up to now. */
export function daysOf(period: Period, now = new Date()): { from?: string; to?: string } {
  if (period.preset === 'custom') return { from: period.from, to: period.to }
  const day = (year: number, month: number, date: number) => dayOf(new Date(year, month, date))
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
  switch (period.preset) {
    case 'today':
      return { from: dayOf(now) }
    case '7d':
      return { from: day(y, m, d - 6) }
    case '30d':
      return { from: day(y, m, d - 29) }
    case 'month':
      return { from: day(y, m, 1) }
    case 'lastMonth':
      return { from: day(y, m - 1, 1), to: day(y, m, 0) }
    case 'year':
      return { from: day(y, 0, 1) }
    case 'all':
      return {}
  }
}

/** As the server is asked for it. `today` from useToday(), so that the answer is asked for anew on the next day. */
export function instantsOf(period: Period, today?: string): { from?: string; to?: string } {
  const { from, to } = daysOf(period, today ? new Date(`${today}T12:00:00`) : undefined)
  return { ...(from ? { from: dayStart(from) } : {}), ...(to ? { to: dayEnd(to) } : {}) }
}

export const periodLabel = (period: Period): string =>
  period.preset === 'custom' ? fmtRange(period.from, period.to) : presetLabel(period.preset)

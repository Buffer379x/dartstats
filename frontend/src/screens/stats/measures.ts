import type { RankingEntry } from '../../api/types'
import i18n from '../../i18n'
import { fmtDec, fmtInt, fmtPct } from '../../ui/format'
import type { Topic } from '../../ui/icons'

interface Measure {
  label: string
  topic: Topic
  value: (e: RankingEntry) => number | null
  format: (value: number) => string
  /** What the value rests on, and how much of it there must be: three good visits make nobody the best. */
  basis?: (e: RankingEntry) => number
  least?: number
  leastText?: string
  note: (e: RankingEntry) => string
  /** Matches against others only, whatever the filter says about training. */
  competitive?: boolean
}

const t = (key: string, values: Record<string, unknown>) => i18n.t(key, values) as string
const darts = (count: number) => t('ranking.darts', { count, darts: fmtInt(count) })
const some = (count: number) => (count > 0 ? count : null)
const record = ({ matches: { played, won } }: RankingEntry) => t('stats.matchesRecord', { won, lost: played - won })

/** With gaps in what was recorded the rate may flatter, so they are named. */
const attempts = ({ checkout: c }: RankingEntry) =>
  t('stats.checkoutHits', { hits: c.recordedHits, attempts: c.recordedAttempts })
  + (c.recordedVisits < c.relevantVisits ? `, ${t('ranking.coverage', { recorded: c.recordedVisits, relevant: c.relevantVisits })}` : '')

export const MEASURES = {
  average: {
    label: 'stats.average', topic: 'scoring', value: (e) => e.x01.average, format: (v) => fmtDec(v, 2),
    basis: (e) => e.x01.darts, least: 90, leastText: 'ranking.leastDarts', note: (e) => darts(e.x01.darts),
  },
  first9: {
    label: 'stats.first9', topic: 'scoring', value: (e) => e.x01.first9, format: (v) => fmtDec(v, 2),
    basis: (e) => e.x01.first9Darts, least: 45, leastText: 'ranking.leastDarts', note: (e) => darts(e.x01.first9Darts),
  },
  checkoutRate: {
    label: 'stats.checkoutRate', topic: 'finish', value: (e) => e.checkout.rate, format: (v) => fmtPct(v),
    basis: (e) => e.checkout.recordedAttempts, least: 10, leastText: 'ranking.leastAttempts',
    note: attempts,
  },
  checkoutHighest: {
    label: 'stats.checkoutHighest', topic: 'finish', value: (e) => e.checkout.highest, format: fmtInt, note: (e) => darts(e.x01.darts),
  },
  count180: {
    label: 'stats.count180', topic: 'scoring', value: (e) => some(e.x01.count180), format: fmtInt, note: (e) => darts(e.x01.darts),
  },
  winRate: {
    label: 'stats.winRate', topic: 'games', value: (e) => e.matches.winRate, format: (v) => fmtPct(v),
    basis: (e) => e.matches.played, least: 3, leastText: 'ranking.leastMatches', note: record, competitive: true,
  },
  wins: {
    label: 'ranking.wins', topic: 'games', value: (e) => some(e.matches.won), format: fmtInt, note: record, competitive: true,
  },
  cricket: {
    label: 'stats.cricketMpr', topic: 'scoring', value: (e) => e.cricket.marksPerRound, format: (v) => fmtDec(v, 2),
    basis: (e) => e.cricket.darts, least: 45, leastText: 'ranking.leastDarts', note: (e) => darts(e.cricket.darts),
  },
} satisfies Record<string, Measure> as Record<string, Measure>

export interface Ranked {
  entry: RankingEntry
  value: number
  /** null: too little to compare with others. */
  place: number | null
}

/** The best first, equal values share a place. At the end those who have thrown too little so far. */
export function rank(entries: readonly RankingEntry[], measure: Measure): Ranked[] {
  const enough = (e: RankingEntry) => !measure.basis || measure.basis(e) >= (measure.least ?? 0)
  const sorted = entries
    .flatMap((entry) => {
      const value = measure.value(entry)
      return value === null ? [] : [{ entry, value, counts: enough(entry) }]
    })
    .sort((a, b) => Number(b.counts) - Number(a.counts) || b.value - a.value || a.entry.name.localeCompare(b.entry.name))
  return sorted.map(({ entry, value, counts }) => ({
    entry,
    value,
    place: counts ? sorted.findIndex((other) => other.value === value) + 1 : null,
  }))
}

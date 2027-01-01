import { expect, it } from 'vitest'
import type { PlayerStats } from '../../api/types'
import { periodOf, trainingPeriods, trainingStep, trendPoints, trendStep } from './periods'

const day = (date: string, d: Partial<PlayerStats['trend'][number]> = {}): PlayerStats['trend'][number] => ({
  date, average: null, darts: 0, matches: 1, first9: null, first9Darts: 0, checkoutHits: 0, checkoutAttempts: 0, ...d,
})

it('puts days into weeks from Monday on and into months', () => {
  expect(periodOf('2026-12-28', 'week')).toBe('2026-12-28')
  expect(periodOf('2027-01-03', 'week')).toBe('2026-12-28')
  expect(periodOf('2027-01-04', 'week')).toBe('2027-01-04')
  expect(periodOf('2027-02-28', 'month')).toBe('2027-02-01')
  expect(periodOf('2027-02-28', 'day')).toBe('2027-02-28')
})

it('adds days up by what their values are based on', () => {
  const trend = [
    day('2027-01-04', { average: 60, darts: 90, checkoutHits: 1, checkoutAttempts: 2 }),
    day('2027-01-05', { average: 30, darts: 30, checkoutHits: 1, checkoutAttempts: 8 }),
    day('2027-01-12'),
  ]
  expect(trendPoints(trend, 'average', 'week').map((p) => [p.date, p.value])).toEqual([['2027-01-04', 52.5], ['2027-01-11', null]])
  expect(trendPoints(trend, 'checkout', 'week')).toEqual([
    { date: '2027-01-04', value: 0.2, note: '2/10' },
    // No recorded attempt is no rate, not one of 0.
    { date: '2027-01-11', value: null, note: undefined },
  ])
})

it('takes longer periods the longer the time and for the checkout rate', () => {
  expect(trendStep([], 'average')).toBe('day')
  expect(trendStep(['2027-01-01', '2027-01-30'], 'average')).toBe('day')
  expect(trendStep(['2027-01-01', '2027-01-30'], 'checkout')).toBe('week')
  expect(trendStep(['2026-01-01', '2027-01-01'], 'average')).toBe('week')
  expect(trendStep(['2026-01-01', '2027-01-01'], 'checkout')).toBe('month')
})

it('keeps periods without training as gaps', () => {
  const days = [
    { date: '2026-11-30', sessions: 1, minutes: 10 },
    { date: '2027-01-31', sessions: 2, minutes: 20.5 },
    { date: '2027-01-02', sessions: 1, minutes: 4 },
  ]
  expect(trainingStep(days.map((d) => d.date))).toBe('week')
  expect(trainingPeriods(days, 'month')).toEqual([
    { date: '2026-11-01', sessions: 1, minutes: 10 },
    { date: '2026-12-01', sessions: 0, minutes: 0 },
    { date: '2027-01-01', sessions: 3, minutes: 24.5 },
  ])
  expect(trainingPeriods(days, 'week')).toHaveLength(9)
  expect(trainingPeriods([], 'day')).toEqual([])
})

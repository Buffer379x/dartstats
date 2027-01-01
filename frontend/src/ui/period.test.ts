import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '../i18n'
import { daysOf, periodLabel } from './period'

const now = new Date(2027, 0, 1, 15)

describe('periods', () => {
  beforeAll(() => i18n.changeLanguage('de'))

  it('counts today as one of the days', () => {
    expect(daysOf({ preset: '7d' }, now)).toEqual({ from: '2026-12-26' })
    expect(daysOf({ preset: '30d' }, now)).toEqual({ from: '2026-12-03' })
  })

  it('goes back over the turn of the year', () => {
    expect(daysOf({ preset: 'lastMonth' }, now)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(daysOf({ preset: 'lastMonth' }, new Date(2027, 2, 31))).toEqual({ from: '2027-02-01', to: '2027-02-28' })
  })

  it('names a chosen stretch by its days', () => {
    expect(periodLabel({ preset: 'custom', from: '2026-12-01', to: '2026-12-24' }).replace(/\s/g, ' ')).toMatch(/^1\.\s?– ?24\. Dez\. 2026$/)
    expect(periodLabel({ preset: 'custom', from: '2026-12-24', to: '2026-12-24' })).toBe('24. Dez. 2026')
    expect(periodLabel({ preset: 'all' })).toBe('Gesamt')
  })
})

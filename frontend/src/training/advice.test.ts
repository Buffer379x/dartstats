import { describe, expect, it } from 'vitest'
import type { PlayerStats } from '../api/types'
import { validateSetup } from '../engine'
import { adviceFrom } from './advice'

type Input = Parameters<typeof adviceFrom>[0]
const stats = (x01: Partial<PlayerStats['x01']>, checkout: Partial<PlayerStats['checkout']> = {}, darts: Record<string, number> = {}) => ({
  x01: { visits: 200, average: 60, first9: 65, ...x01 },
  checkout: { recordedHits: 0, recordedAttempts: 0, doubles: [], ...checkout },
  darts,
}) as unknown as Input
const reasons = (input: Input) => adviceFrom(input)?.map((a) => a.reason)

describe('training advice', () => {
  it('says nothing without enough figures', () => {
    expect(adviceFrom(stats({ average: null, first9: null }))).toBeNull()
    expect(adviceFrom(stats({}, { recordedHits: 0, recordedAttempts: 29 }, { S20: 149 }))).toBeNull()
  })

  it('compares the checkout rate with the average of the player', () => {
    const checkout = { recordedHits: 6, recordedAttempts: 50 }
    expect(adviceFrom(stats({}, checkout))).toMatchObject([{ reason: 'finishing', config: { mode: 'bobs27' }, rate: 0.12, hits: 6, attempts: 50 }])
    // The same rate is fine for somebody who scores less.
    expect(reasons(stats({ average: 40, first9: 42 }, checkout))).toEqual(['balanced'])
  })

  it('names a double only if it is far behind the others', () => {
    const double = (segment: number, hits: number, attempts: number) => ({ segment, hits, attempts, darts: {} })
    const of = (...doubles: ReturnType<typeof double>[]) => adviceFrom(stats({}, { recordedHits: 30, recordedAttempts: 100, doubles }))
    expect(of(double(16, 2, 40), double(20, 18, 50), double(8, 10, 30))).toMatchObject([{ reason: 'double', segment: 16, config: { mode: 'targets', targets: ['D16'] } }])
    expect(of(double(25, 1, 40), double(20, 18, 50))).toMatchObject([{ config: { targets: ['DB'] } }])
    expect(of(double(16, 0, 19), double(20, 18, 50))?.[0].reason).toBe('balanced')
  })

  it('puts the weakest first and stops after three', () => {
    const all = adviceFrom(stats({ average: 60, first9: 90 }, {
      recordedHits: 1, recordedAttempts: 100,
      doubles: [{ segment: 16, hits: 0, attempts: 30, darts: {} }, { segment: 20, hits: 1, attempts: 70, darts: {} }],
    }, { T20: 5, S20: 150, S5: 40, S1: 30 }))!
    expect(all.map((a) => a.reason)).toEqual(['double', 'finishing', 'triple'])
    for (const { config } of all) expect(() => validateSetup(config, [{ members: ['a'] }])).not.toThrow()
  })

  it('sees when the points are lost at the end of a leg', () => {
    expect(reasons(stats({ average: 50, first9: 75 }))).toEqual(['endgame'])
    expect(adviceFrom(stats({ average: 50, first9: 75, visits: 59 }))).toBeNull()
  })
})

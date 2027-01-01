import { expect, it } from 'vitest'
import { byRing, merged, numberOf, onNumber, totalOf } from './heat'

it('counts darts by ring and by number', () => {
  const darts = merged([{ T20: 2, S20: 3, D5: 1 }, { T20: 1, SB: 1, DB: 2, M: 4 }])
  expect(totalOf(darts)).toBe(14)
  expect(byRing(darts)).toEqual({ triple: 3, double: 1, single: 3, bull: 3, miss: 4 })
  expect(onNumber(darts, 20)).toBe(6)
  expect(onNumber(darts, 25)).toBe(3)
  expect(numberOf('M')).toBeNull()
})

import { expect, test } from 'vitest'
import type { RankingEntry } from '../../api/types'
import { MEASURES, rank } from './measures'

const entry = (name: string, average: number | null, darts: number, count180 = 0): RankingEntry => ({
  playerId: name, name,
  x01: { darts, average, first9: null, first9Darts: 0, count180 },
  checkout: { highest: null, rate: null, recordedHits: 0, recordedAttempts: 0, relevantVisits: 0, recordedVisits: 0 },
  cricket: { darts: 0, marksPerRound: null },
  matches: { played: 0, won: 0, winRate: null },
})
const places = (list: RankingEntry[], measure: string) => rank(list, MEASURES[measure]).map((r) => [r.entry.name, r.place])

test('the best first, equal values share a place, and too few darts get none', () => {
  const list = [entry('a', 40, 90), entry('b', 99, 89), entry('c', 55, 300), entry('d', 55, 120), entry('e', null, 0), entry('f', 99, 30)]
  expect(places(list, 'average')).toEqual([['c', 1], ['d', 1], ['a', 3], ['b', null], ['f', null]])
})

test('a value of somebody without enough darts does not move the places of others', () => {
  expect(places([entry('a', 50, 30), entry('b', 50, 90)], 'average')).toEqual([['b', 1], ['a', null]])
})

test('who has thrown no 180 is not in the list of the 180s', () => {
  expect(places([entry('a', 40, 90), entry('b', 50, 9, 1)], 'count180')).toEqual([['b', 1]])
})

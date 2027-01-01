import { beforeAll, expect, test } from 'vitest'
import type { Fixture, Tournament } from '../../api/types'
import i18n from '../../i18n'
import { isMatchOf, matchCount, roundName, sideName, slotOf } from './rounds'

beforeAll(async () => {
  await i18n.changeLanguage('de')
})

const fixture = (id: string, part: Partial<Fixture> = {}): Fixture =>
  ({ id, entrants: [null, null], from: [null, null], match: null, score: null, winner: null, walkover: false, ...part })
const five = {
  kind: 'knockout',
  entrants: ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name: null, members: [{ playerId: name, name }] })),
  rounds: [
    [fixture('r1-2', { entrants: [3, 4] })],
    [
      fixture('r2-1', { entrants: [0, null], from: [null, { winnerOf: 'r1-2' }] }),
      fixture('r2-2', { entrants: [1, 2] }),
    ],
    [
      fixture('third', { from: [{ loserOf: 'r2-1' }, { loserOf: 'r2-2' }] }),
      fixture('r3-1', { from: [{ winnerOf: 'r2-1' }, { winnerOf: 'r2-2' }] }),
    ],
  ],
} as unknown as Tournament

test('the last rounds of a knockout have names', () => {
  expect([0, 1, 2].map((i) => roundName(five, i))).toEqual(['Viertelfinale', 'Halbfinale', 'Finale'])
  expect(roundName({ kind: 'league', rounds: [[], []] }, 1)).toBe('Runde 2')
})

test('until somebody is known it says where they come from', () => {
  expect(sideName(five, five.rounds[1][0], 0)).toBe('A')
  expect(sideName(five, five.rounds[1][0], 1)).toBe('Sieger Viertelfinale')
  expect(sideName(five, five.rounds[2][0], 1)).toBe('Verlierer Halbfinale 2')
})

test('a match belongs to a fixture only with the same players', () => {
  const sides = (...ids: string[]) => ids.map((id) => ({ members: [{ playerId: id }] }))
  const semifinal = five.rounds[1][1]
  expect(isMatchOf(five, semifinal, sides('C', 'B'))).toBe(true)
  expect(isMatchOf(five, semifinal, sides('B', 'D'))).toBe(false)
  expect(isMatchOf(five, five.rounds[1][0], sides('A', 'D'))).toBe(false)
})

test('the number of matches', () => {
  expect(matchCount('knockout', 5, { twice: true, third: false })).toBe(4)
  expect(matchCount('knockout', 3, { twice: false, third: true })).toBe(2)
  expect(matchCount('league', 5, { twice: true, third: true })).toBe(20)
})

test('a fixture stands between the two before it', () => {
  expect(['r1-3', 'r2-2', 'r3-1'].map(slotOf)).toEqual([{ row: 3, span: 1 }, { row: 3, span: 2 }, { row: 1, span: 4 }])
})

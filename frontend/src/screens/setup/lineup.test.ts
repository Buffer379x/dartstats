import { expect, test } from 'vitest'
import { arrivals } from '../codes/useLobby'
import { soloWith, teamsWith } from './lineup'

const teams = (...ids: string[][]) => ids.map((playerIds) => ({ name: '', playerIds }))
const lines = (drafts: { playerIds: string[] }[]) => drafts.map((d) => d.playerIds)

test('arrivals tell who came and who went', () => {
  expect(arrivals(['a', 'b'], ['b', 'c', 'd'])).toEqual({ joined: ['c', 'd'], left: ['a'] })
})

test('several at once all find a place, in the order they came', () => {
  const change = { joined: ['b', 'c', 'd'], left: ['x'] }
  expect(soloWith(['a', 'x', 'c'], change)).toEqual(['a', 'c', 'b', 'd'])
  expect(lines(teamsWith(teams(['a'], ['x']), change))).toEqual([['a', 'c'], ['b', 'd']])
  expect(lines(teamsWith(teams(['a', 'b'], []), { joined: ['b', 'c'], left: [] }))).toEqual([['a', 'b'], ['c']])
})

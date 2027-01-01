import { expect, test } from 'vitest'
import type { BoardView, StoredEvent } from '../api/types'
import { codeInHash, plainCode, spaced } from '../screens/codes/code'
import { mergeBoard } from './board'

const event = (seq: number) => ({ seq, id: `e${seq}` }) as StoredEvent
const view = (id: string, version: number, seqs: number[]) =>
  ({ match: { id, version }, events: seqs.map(event) }) as unknown as BoardView
const seqs = (v: BoardView | null) => v?.events.map((e) => e.seq)

test('news of the same match are added, once', () => {
  const known = view('a', 2, [1, 2])
  expect(seqs(mergeBoard(known, view('a', 4, [3, 4])))).toEqual([1, 2, 3, 4])
  expect(seqs(mergeBoard(known, view('a', 3, [2, 3])))).toEqual([1, 2, 3])
})

test('a gap asks for everything again', () => {
  expect(mergeBoard(view('a', 1, [1]), view('a', 3, [3]))).toBeNull()
  expect(mergeBoard(null, view('a', 2, [1]))).toBeNull()
  expect(mergeBoard(view('a', 1, [1]), view('b', 2, [2]))).toBeNull()
})

test('another match, or none, takes the place of the last', () => {
  expect(seqs(mergeBoard(view('a', 2, [1, 2]), view('b', 1, [1])))).toEqual([1])
  expect(mergeBoard(view('a', 1, [1]), { match: null, events: [] })?.match).toBeNull()
  expect(seqs(mergeBoard(null, view('a', 1, [1])))).toEqual([1])
})

test('codes survive gaps, small letters and links', () => {
  expect(plainCode(' abcd-2345 ')).toBe('ABCD2345')
  expect(codeInHash('#abc%20def')).toBe('ABCDEF')
  expect(codeInHash('#%')).toBe('')
  expect(spaced('ABCD2345')).toBe('ABCD 2345')
})

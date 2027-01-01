import { describe, expect, it } from 'vitest'
import type { Achievement, Goal, PlayerStats } from '../api/types'
import { newIn } from '../screens/match/NewAchievements'
import { doneOf, sorted } from './goals'

const goal = (period: Goal['period'], kind: Goal['kind']): Goal => ({ period, kind, target: 3 })

describe('goals', () => {
  it('reads how far they are from the statistics of the period', () => {
    const stats = { matches: { played: 4 }, training: { sessions: 2, minutes: 35 }, x01: { count180: 1 } } as PlayerStats
    expect((['matches', 'sessions', 'minutes', 'count180'] as const).map((kind) => doneOf(goal('week', kind), stats))).toEqual([4, 2, 35, 1])
  })

  it('always stand in the same order', () => {
    expect(sorted([goal('month', 'matches'), goal('week', 'count180'), goal('week', 'matches')])).toEqual([
      goal('week', 'matches'),
      goal('week', 'count180'),
      goal('month', 'matches'),
    ])
  })
})

describe('achievements of a match', () => {
  it('names only the hardest of each kind, and only what was reached here', () => {
    const at = (matchId: string) => ({ matchId, date: '2026-01-01T10:00:00Z' })
    const list: Achievement[] = [
      { kind: 'average', value: 62, tiers: [{ goal: 40, reached: at('a') }, { goal: 50, reached: at('b') }, { goal: 60, reached: at('b') }, { goal: 75, reached: null }] },
      { kind: 'wins', value: 1, tiers: [{ goal: 1, reached: at('a') }, { goal: 10, reached: null }] },
      // A tournament has no match of its own.
      { kind: 'titles', value: 1, tiers: [{ goal: 1, reached: { matchId: null, date: '2026-01-01T10:00:00Z' } }] },
    ]
    expect(newIn('b', list)).toEqual([{ kind: 'average', goal: 60 }])
    expect(newIn('c', list)).toEqual([])
  })
})

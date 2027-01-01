import { useQueries } from '@tanstack/react-query'
import { api } from '../api/endpoints'
import type { Goal, PlayerStats } from '../api/types'
import { useMe } from '../app/session'
import { dayOf, dayStart } from '../ui/dates'
import { periodOf } from '../screens/stats/periods'

export const PERIODS = ['week', 'month'] as const
export const KINDS = ['matches', 'sessions', 'minutes', 'count180'] as const

export const goalKey = (g: Goal) => `${g.period}-${g.kind}`

/** Always in the same order, the week first. */
export const sorted = (goals: Goal[]) =>
  goals.toSorted((a, b) => PERIODS.indexOf(a.period) - PERIODS.indexOf(b.period) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind))

export function doneOf(goal: Goal, stats: PlayerStats): number {
  switch (goal.kind) {
    case 'matches':
      return stats.matches.played
    case 'sessions':
      return stats.training.sessions
    case 'minutes':
      return stats.training.minutes
    case 'count180':
      return stats.x01.count180
  }
}

export interface GoalProgress {
  goal: Goal
  /** null: not known yet. */
  done: number | null
}

/** The own goals with how far they are in the week and the month of today. */
export function useGoals(enabled: boolean): GoalProgress[] {
  const me = useMe()
  // Kept on this device since before there were goals, an account may come without them.
  const goals = sorted((me.settings as Partial<typeof me.settings>).goals ?? [])
  const today = dayOf(new Date())
  const results = useQueries({
    queries: PERIODS.map((period) => {
      const from = dayStart(periodOf(today, period))
      return {
        queryKey: ['stats', me.playerId, 'goals', from, period],
        queryFn: ({ signal }: { signal: AbortSignal }) => api.stats(me.playerId, { from }, signal),
        enabled: enabled && goals.some((g) => g.period === period),
        staleTime: 0,
      }
    }),
  })
  return goals.map((goal) => {
    const stats = results[PERIODS.indexOf(goal.period)].data
    return { goal, done: stats ? doneOf(goal, stats) : null }
  })
}

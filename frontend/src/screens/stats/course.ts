import { CLOCK_TARGETS, type GameConfig, type MatchState } from '../../engine'

export interface Course {
  set: number
  leg: number
  /** For each side what it had at the beginning and after each of its visits. */
  sides: number[][]
}

/**
 * Where points add up. Not in Killer, which is about lives, in checkout training, where every task begins anew,
 * and in Cricket only where points help whoever scores them.
 */
export const hasCourse = (config: GameConfig): boolean =>
  config.mode === 'cricket' ? config.variant === 'standard' : config.mode !== 'killer' && config.mode !== 'checkout'

/** What has to be reached, null where the most points win. */
export const goalOf = (config: GameConfig): number | null =>
  config.mode === 'x01' ? config.start : config.mode === 'clock' ? CLOCK_TARGETS : null

/**
 * How the points of each leg came together. In X01 they are counted upwards, from nothing to the start value,
 * so that whoever is ahead is above in every game.
 */
export function coursesOf(config: GameConfig, state: MatchState): Course[] {
  const reached = (points: number) => (config.mode === 'x01' ? config.start - points : points)
  const courses: Course[] = []
  for (const visit of state.visits) {
    let course = courses.find((c) => c.set === visit.set && c.leg === visit.leg)
    if (!course) courses.push((course = { set: visit.set, leg: visit.leg, sides: state.sides.map(() => []) }))
    const points = course.sides[visit.side]
    if (points.length === 0) points.push(reached(visit.before))
    points.push(reached(visit.after))
  }
  // Who has not thrown yet starts where the others did.
  for (const { sides } of courses) {
    const start = sides.find((points) => points.length > 0)![0]
    for (const points of sides) if (points.length === 0) points.push(start)
  }
  return courses
}

import { ALL_DARTS, SCORING_DARTS, satisfies, type Dart } from './darts'
import type { SegmentRule } from './types'

/** What can still happen within a visit: which totals and finishes are reachable. */

const finishers: Record<SegmentRule, readonly Dart[]> = {
  straight: SCORING_DARTS.filter((d) => satisfies(d, 'straight')),
  double: SCORING_DARTS.filter((d) => satisfies(d, 'double')),
  master: SCORING_DARTS.filter((d) => satisfies(d, 'master')),
}

const oneDartFinish: Record<SegmentRule, ReadonlySet<number>> = {
  straight: new Set(finishers.straight.map((d) => d.value)),
  double: new Set(finishers.double.map((d) => d.value)),
  master: new Set(finishers.master.map((d) => d.value)),
}

export function isOneDartFinish(remaining: number, out: SegmentRule): boolean {
  return oneDartFinish[out].has(remaining)
}

/** Is `remaining` a bust, i.e. a score from which the leg can never be finished? */
export function isDeadScore(remaining: number, out: SegmentRule): boolean {
  return remaining < 0 || (remaining === 1 && out !== 'straight')
}

const finishCache = new Map<string, boolean>()

/** Can `remaining` be checked out with exactly at most `darts` darts? */
export function canFinish(
  remaining: number,
  darts: number,
  out: SegmentRule,
  opened = true,
  inRule: SegmentRule = 'straight',
): boolean {
  if (remaining <= 0 || darts <= 0 || remaining > darts * 60) return false
  const needsIn = !opened && inRule !== 'straight'
  const key = `${remaining}|${darts}|${out}|${needsIn ? inRule : '-'}`
  const cached = finishCache.get(key)
  if (cached !== undefined) return cached
  let result = false
  for (const dart of ALL_DARTS) {
    const counts = !needsIn || satisfies(dart, inRule)
    if (!counts) continue
    const rest = remaining - dart.value
    if (rest === 0 ? satisfies(dart, out) : !isDeadScore(rest, out) && canFinish(rest, darts - 1, out)) {
      result = true
      break
    }
  }
  if (!result && needsIn) result = canFinish(remaining, darts - 1, out, false, inRule)
  finishCache.set(key, result)
  return result
}

/** Fewest darts (1..3) that can finish `remaining`, or null if three are not enough. */
export function minDartsToFinish(
  remaining: number,
  out: SegmentRule,
  opened = true,
  inRule: SegmentRule = 'straight',
): number | null {
  for (let darts = 1; darts <= 3; darts++) {
    if (canFinish(remaining, darts, out, opened, inRule)) return darts
  }
  return null
}

const totalsCache = new Map<string, ReadonlySet<number>>()

/** All sums three darts can produce, taking a pending in-rule into account. */
export function possibleTotals(opened: boolean, inRule: SegmentRule): ReadonlySet<number> {
  const needsIn = !opened && inRule !== 'straight'
  const key = needsIn ? inRule : '-'
  const cached = totalsCache.get(key)
  if (cached) return cached
  let states = new Set<string>([`0|${needsIn ? 0 : 1}`])
  for (let i = 0; i < 3; i++) {
    const next = new Set<string>()
    for (const state of states) {
      const [sum, open] = state.split('|').map(Number)
      for (const dart of ALL_DARTS) {
        const isOpen = open === 1 || satisfies(dart, inRule)
        next.add(`${isOpen ? sum + dart.value : sum}|${isOpen ? 1 : 0}`)
      }
    }
    states = next
  }
  const totals = new Set([...states].map((s) => Number(s.split('|')[0])))
  totalsCache.set(key, totals)
  return totals
}

/** Sums of up to n darts, by index. */
const sums: ReadonlySet<number>[] = [new Set([0])]
for (let i = 1; i <= 3; i++) {
  sums.push(new Set([...sums[i - 1]].flatMap((sum) => ALL_DARTS.map((dart) => sum + dart.value))))
}

function canBust(remaining: number, darts: number, out: SegmentRule): boolean {
  if (darts === 0) return false
  return ALL_DARTS.some((dart) => {
    const rest = remaining - dart.value
    return rest === 0 ? !satisfies(dart, out) : isDeadScore(rest, out) || canBust(rest, darts - 1, out)
  })
}

/**
 * Could any dart of a visit have been thrown at a finishing segment? True only if
 * some sequence of three darts passes such a position and still gives the reported
 * result. If not, the number of attempts is zero and nobody has to be asked.
 */
export function attemptsPossible(before: number, after: number, bust: boolean, out: SegmentRule): boolean {
  for (let thrown = 0; thrown < 3; thrown++) {
    const left = 3 - thrown
    for (const sum of sums[thrown]) {
      const rest = before - sum
      if (!isOneDartFinish(rest, out)) continue
      if (bust ? canBust(rest, left, out) : sums[left].has(rest - after)) return true
    }
  }
  return false
}

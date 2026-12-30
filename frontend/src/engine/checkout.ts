import { SCORING_DARTS, satisfies, type Dart } from './darts'
import { canFinish, isDeadScore } from './finish'
import type { DartCode, SegmentRule } from './types'

export interface CheckoutOptions {
  /** Double segments the player likes, best first (1..20, 25 for bull). */
  preferredDoubles?: readonly number[]
  limit?: number
}

const DEFAULT_DOUBLES = [20, 16, 8, 18, 12, 10, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1, 25]

/** How hard is a dart that only sets up the finish? Lower is better. */
function setupCost(dart: Dart): number {
  if (dart.segment === 25) return dart.multiplier === 1 ? 9 : 18
  if (dart.multiplier === 1) return dart.segment >= 15 ? 1 : 2
  if (dart.multiplier === 2) return 20
  return dart.segment === 20 ? 6 : dart.segment === 19 ? 7 : dart.segment >= 17 ? 8 : 13 + (17 - dart.segment) / 4
}

function lastCost(dart: Dart, preferred: readonly number[]): number {
  const favourite = preferred.indexOf(dart.segment)
  if (dart.multiplier === 2 && favourite >= 0) return favourite - 30
  if (dart.multiplier === 1) return dart.segment === 25 ? 6 : 0
  if (dart.multiplier === 3) return 8 + (20 - dart.segment) / 4
  return DEFAULT_DOUBLES.indexOf(dart.segment) + (dart.segment === 25 ? 4 : 0)
}

/** Penalty if hitting the single instead of the treble leaves no finish. */
function missCost(dart: Dart, remaining: number, dartsLeft: number, out: SegmentRule): number {
  if (dart.multiplier !== 3) return 0
  const rest = remaining - dart.segment
  return isDeadScore(rest, out) || !canFinish(rest, dartsLeft, out) ? 4 : 0
}

/**
 * Finishing routes for `remaining` with `darts` darts in hand, best first.
 * Empty when no finish exists.
 */
export function suggestCheckouts(
  remaining: number,
  darts: number,
  out: SegmentRule,
  options: CheckoutOptions = {},
): DartCode[][] {
  const preferred = options.preferredDoubles ?? []
  const best = new Map<string, { route: DartCode[]; cost: number }>()

  const walk = (rest: number, left: number, route: Dart[], cost: number) => {
    if (!canFinish(rest, left, out)) return
    for (const dart of SCORING_DARTS) {
      const after = rest - dart.value
      if (after === 0 && satisfies(dart, out)) {
        const total = cost + lastCost(dart, preferred) + route.length * 25
        const codes = [...route.map((d) => d.code), dart.code]
        // The same darts in another order are not an alternative.
        const key = [...codes.slice(0, -1)].sort().join() + '>' + dart.code
        const known = best.get(key)
        if (!known || total < known.cost) best.set(key, { route: codes, cost: total })
      } else if (after > 0 && left > 1 && !isDeadScore(after, out)) {
        const order = route.length === 1 && route[0].value < dart.value ? 1 : 0
        walk(after, left - 1, [...route, dart], cost + setupCost(dart) + missCost(dart, rest, left - 1, out) + order)
      }
    }
  }
  walk(remaining, Math.min(darts, 3), [], 0)

  return [...best.values()]
    .sort((a, b) => a.cost - b.cost || a.route.join().localeCompare(b.route.join()))
    .slice(0, options.limit ?? 3)
    .map((r) => r.route)
}

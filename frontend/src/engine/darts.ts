import { EngineError, type DartCode, type SegmentRule } from './types'

export interface Dart {
  code: DartCode
  multiplier: 0 | 1 | 2 | 3
  /** 1..20, 25 for both bulls, 0 for a miss. */
  segment: number
  value: number
}

const table = new Map<DartCode, Dart>()
table.set('M', { code: 'M', multiplier: 0, segment: 0, value: 0 })
for (let n = 1; n <= 20; n++) {
  table.set(`S${n}`, { code: `S${n}`, multiplier: 1, segment: n, value: n })
  table.set(`D${n}`, { code: `D${n}`, multiplier: 2, segment: n, value: 2 * n })
  table.set(`T${n}`, { code: `T${n}`, multiplier: 3, segment: n, value: 3 * n })
}
table.set('SB', { code: 'SB', multiplier: 1, segment: 25, value: 25 })
table.set('DB', { code: 'DB', multiplier: 2, segment: 25, value: 50 })

export const ALL_DARTS: readonly Dart[] = [...table.values()]
export const SCORING_DARTS: readonly Dart[] = ALL_DARTS.filter((d) => d.value > 0)

export function parseDart(code: unknown): Dart {
  const dart = typeof code === 'string' ? table.get(code) : undefined
  if (!dart) throw new EngineError('invalid_dart')
  return dart
}

/** Does this dart satisfy an in- or out-rule? A miss never does. */
export function satisfies(dart: Dart, rule: SegmentRule): boolean {
  if (dart.multiplier === 0) return false
  if (rule === 'straight') return true
  if (rule === 'double') return dart.multiplier === 2
  return dart.multiplier >= 2
}

import type { DartCode } from '../engine'

/** The numbers clockwise from the top. */
export const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const

/** Outer edges of a steel dart board in millimetres: bull, 25, inner single, triple, outer single, double. */
export const BOARD_RADII = [6.35, 15.9, 99, 107, 162, 170] as const

const [BULL, OUTER_BULL, TRIPLE_IN, TRIPLE_OUT, DOUBLE_IN, DOUBLE_OUT] = BOARD_RADII

/** Millimetres from the centre, x to the right and y up. */
export type BoardPoint = readonly [x: number, y: number]

/** The middle of a field. For a single that is the big part outside the triple, for the 25 the part above the bull. */
export function middleOf(code: DartCode): BoardPoint {
  if (code === 'DB') return [0, 0]
  if (code === 'SB') return [0, (BULL + OUTER_BULL) / 2]
  const radius = { T: (TRIPLE_IN + TRIPLE_OUT) / 2, D: (DOUBLE_IN + DOUBLE_OUT) / 2 }[code[0]] ?? (TRIPLE_OUT + DOUBLE_IN) / 2
  const angle = (BOARD_ORDER.findIndex((n) => n === Number(code.slice(1))) * Math.PI) / 10
  return [radius * Math.sin(angle), radius * Math.cos(angle)]
}

export function fieldAt([x, y]: BoardPoint): DartCode {
  const radius = Math.hypot(x, y)
  if (radius <= BULL) return 'DB'
  if (radius <= OUTER_BULL) return 'SB'
  if (radius > DOUBLE_OUT) return 'M'
  const number = BOARD_ORDER[(Math.round((Math.atan2(x, y) / Math.PI) * 10) + 20) % 20]
  const ring = radius > DOUBLE_IN ? 'D' : radius > TRIPLE_IN && radius <= TRIPLE_OUT ? 'T' : 'S'
  return `${ring}${number}`
}

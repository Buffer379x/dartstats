/** Where darts landed, from counts per dart code. */

export type Darts = Record<string, number>
export type Ring = 'triple' | 'double' | 'single' | 'bull' | 'miss'

export const RINGS: readonly Ring[] = ['triple', 'double', 'single', 'bull', 'miss']

export const totalOf = (darts: Darts) => Object.values(darts).reduce((a, b) => a + b, 0)

export function ringOf(code: string): Ring {
  if (code === 'M') return 'miss'
  if (code === 'SB' || code === 'DB') return 'bull'
  return code.startsWith('T') ? 'triple' : code.startsWith('D') ? 'double' : 'single'
}

/** 1 to 20, 25 for both parts of the bull, null for a miss. */
export function numberOf(code: string): number | null {
  const ring = ringOf(code)
  return ring === 'miss' ? null : ring === 'bull' ? 25 : Number(code.slice(1))
}

export function byRing(darts: Darts): Record<Ring, number> {
  const rings: Record<Ring, number> = { triple: 0, double: 0, single: 0, bull: 0, miss: 0 }
  for (const [code, count] of Object.entries(darts)) rings[ringOf(code)] += count
  return rings
}

export const onNumber = (darts: Darts, number: number) =>
  totalOf(Object.fromEntries(Object.entries(darts).filter(([code]) => numberOf(code) === number)))

export function merged(all: readonly Darts[]): Darts {
  const sum: Darts = {}
  for (const darts of all) {
    for (const [code, count] of Object.entries(darts)) sum[code] = (sum[code] ?? 0) + count
  }
  return sum
}

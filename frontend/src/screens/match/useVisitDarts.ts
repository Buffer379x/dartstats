import { useState } from 'react'
import type { DartCode } from '../../engine'

/** Every dart keeps its place in the visit, also when it is another one after all. */
export interface VisitDarts {
  darts: DartCode[]
  /** The one that is about to be replaced. null: the next one goes to the end. */
  at: number | null
  /** What was thrown before the dart that is entered next. */
  before: DartCode[]
  /** The visit with this dart. Cut off where it is over, for nobody throws on after a bust or the last double. */
  including: (code: DartCode, over?: (darts: DartCode[]) => boolean) => DartCode[]
  put: (darts: DartCode[]) => void
  /** Touched once more, it stays what it was. */
  choose: (index: number) => void
  /** Without having chosen one: the last. */
  takeOut: () => void
}

export function useVisitDarts(initial: DartCode[] = []): VisitDarts {
  const [{ darts, at }, set] = useState<{ darts: DartCode[]; at: number | null }>({ darts: initial, at: null })
  return {
    darts,
    at,
    before: at === null ? darts : darts.slice(0, at),
    including: (code, over) => {
      const all = at === null ? [...darts, code] : darts.map((dart, i) => (i === at ? code : dart))
      const last = over ? all.findIndex((_, i) => over(all.slice(0, i + 1))) : -1
      return last < 0 ? all : all.slice(0, last + 1)
    },
    put: (next) => set({ darts: next, at: null }),
    choose: (index) => set((prev) => ({ ...prev, at: prev.at === index ? null : index })),
    takeOut: () => set((prev) => ({ darts: prev.darts.filter((_, i) => i !== (prev.at ?? prev.darts.length - 1)), at: null })),
  }
}

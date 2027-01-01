import type { FocusEvent, KeyboardEvent } from 'react'

/**
 * Lets the keyboard look at the same values as the pointer: the arrows go from one to the next,
 * Home and End to the ends. Screen readers have the table below the chart.
 */
export function useArrowKeys(count: number, at: number | null, show: (index: number | null) => void) {
  return {
    tabIndex: 0,
    // Somebody who came with the keyboard sees at once that there is something to look at.
    onFocus: (e: FocusEvent<SVGSVGElement>) => {
      if (at === null && count > 0 && e.currentTarget.matches(':focus-visible')) show(count - 1)
    },
    onBlur: () => show(null),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || count === 0) return
      const last = count - 1
      const next = {
        ArrowLeft: at === null ? last : Math.max(0, at - 1),
        ArrowRight: at === null ? 0 : Math.min(last, at + 1),
        Home: 0,
        End: last,
      }[e.key]
      if (next === undefined) return
      e.preventDefault()
      show(next)
    },
  }
}

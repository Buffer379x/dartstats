import { useSyncExternalStore } from 'react'

export type LayoutKind = 'phone' | 'tablet' | 'desktop'

function computeLayout(): LayoutKind {
  if (typeof window === 'undefined') return 'desktop'
  const w = window.innerWidth
  // A phone held sideways is as wide as a small tablet, but only as high as a hand. A low window needs the same.
  if (w < 744 || (window.innerHeight < 520)) return 'phone'
  if (w < 1180) return 'tablet'
  // Touch tablets at wide landscape (e.g. 1180+) still count as tablet if coarse pointer
  if (window.matchMedia?.('(pointer: coarse)').matches && w < 1400) return 'tablet'
  return 'desktop'
}

let cached: LayoutKind = computeLayout()
const listeners = new Set<() => void>()

// One handler for all: whoever compares first updates the shared value, so everybody has to be told.
function update() {
  const next = computeLayout()
  if (next === cached) return
  cached = next
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    cached = computeLayout()
    window.addEventListener('resize', update)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('resize', update)
  }
}

export function useLayout(): LayoutKind {
  return useSyncExternalStore(subscribe, () => cached, () => 'desktop')
}

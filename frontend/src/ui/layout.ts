import { useSyncExternalStore } from 'react'

export type LayoutKind = 'phone' | 'tablet' | 'desktop'

function computeLayout(): LayoutKind {
  if (typeof window === 'undefined') return 'desktop'
  const w = window.innerWidth
  if (w < 744) return 'phone'
  if (w < 1180) return 'tablet'
  // Touch tablets at wide landscape (e.g. 1180+) still count as tablet if coarse pointer
  if (window.matchMedia?.('(pointer: coarse)').matches && w < 1400) return 'tablet'
  return 'desktop'
}

let cached: LayoutKind = computeLayout()

function subscribe(listener: () => void): () => void {
  const update = () => {
    const next = computeLayout()
    if (next !== cached) {
      cached = next
      listener()
    }
  }
  window.addEventListener('resize', update)
  return () => window.removeEventListener('resize', update)
}

export function useLayout(): LayoutKind {
  return useSyncExternalStore(subscribe, () => cached, () => 'desktop')
}

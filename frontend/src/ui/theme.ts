import type { ThemeChoice } from '../api/types'

const STORAGE_KEY = 'dartstats.theme'
const DARK_COLOR = '#10141C'
const LIGHT_COLOR = '#F4F5F6'

export function readStoredTheme(): ThemeChoice {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return 'system'
}

export function resolveTheme(choice: ThemeChoice): 'light' | 'dark' {
  if (choice === 'light' || choice === 'dark') return choice
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'dark'
}

export function applyTheme(choice: ThemeChoice): 'light' | 'dark' {
  try {
    localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // Ignore storage errors.
  }
  const resolved = resolveTheme(choice)
  document.documentElement.setAttribute('data-theme', resolved)
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', resolved === 'dark' ? DARK_COLOR : LIGHT_COLOR)
  return resolved
}

export function watchSystemTheme(choice: ThemeChoice): () => void {
  applyTheme(choice)
  if (choice !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
    return () => undefined
  }
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const listener = () => applyTheme('system')
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

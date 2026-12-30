import type { GameConfig } from '../engine'

export interface SavedMatchSetup {
  config: GameConfig
  teams: boolean
  sides: { name: string | null; playerIds: string[] }[]
}

const KEY = 'dartstats.last-setup'

export function loadLastSetup(): SavedMatchSetup | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SavedMatchSetup
    if (!parsed || !parsed.config || !Array.isArray(parsed.sides)) return null
    return parsed
  } catch {
    return null
  }
}

export function saveLastSetup(setup: SavedMatchSetup): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(setup))
  } catch {
    // Ignore storage quota errors.
  }
}

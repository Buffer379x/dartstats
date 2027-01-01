import type { GhostKind } from '../api/types'
import type { GameConfig } from '../engine'
import * as vault from '../offline/vault'

export interface SavedMatchSetup {
  config: GameConfig
  teams: boolean
  sides: { name: string | null; playerIds: string[] }[]
  /** Everybody entered their own visits. */
  remote?: boolean
  /** Which ghost was played against last. */
  ghost?: GhostKind
}

const KEY = 'last-setup'
let last: SavedMatchSetup | null = null

/** Part of signing in, so that screens can read the setup without waiting. */
export async function restoreLastSetup(): Promise<void> {
  last = await vault.load<SavedMatchSetup>(KEY).catch(() => null)
}

export const loadLastSetup = (): SavedMatchSetup | null => last

export function saveLastSetup(setup: SavedMatchSetup): void {
  last = setup
  void vault.save('cache', KEY, setup).catch(() => undefined)
}

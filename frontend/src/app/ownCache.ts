import { ApiError } from '../api/client'
import * as vault from '../offline/vault'

/**
 * What the server knows of the own matches, and the last known answer while it cannot be reached. Reading it
 * does not notice when something was deleted, so it has to be told with forget().
 */
export function ownCache<T>(name: string, ask: () => Promise<T>) {
  /** Counts what makes earlier answers worthless, even those still under way. */
  let generation = 0
  let writing: Promise<void> = Promise.resolve()

  return {
    async load(): Promise<{ value: T; cached: boolean }> {
      const owner = vault.owner()
      const asked = generation
      try {
        const value = await ask()
        if (vault.owner() === owner && generation === asked) {
          writing = vault.save('cache', name, { value }).catch(() => undefined)
          await writing
        }
        return { value, cached: false }
      } catch (error) {
        if (!(error instanceof ApiError) || !error.isTransient) throw error
        const known = await vault.load<{ value: T }>(name)
        // Up to 0.11.0 it was kept without the frame around it.
        if (!known || !('value' in known)) throw error
        return { value: known.value, cached: true }
      }
    },
    forget(): void {
      generation++
      const owner = vault.owner()
      void writing.then(() => (vault.owner() === owner ? vault.remove(name) : undefined)).catch(() => undefined)
    },
  }
}

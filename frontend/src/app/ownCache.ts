import { ApiError } from '../api/client'
import * as vault from '../offline/vault'

/**
 * What the server knows of the own matches, and the last known answer while it cannot be reached. Reading it
 * does not notice when something was deleted, so it has to be told with forget().
 */
export function ownCache<T>(name: string, ask: () => Promise<T>) {
  /** Counts the questions. Only an answer to a newer one than the last that was kept may be kept. */
  let asked = 0
  let kept = 0
  let writing: Promise<void> = Promise.resolve()

  return {
    async load(): Promise<{ value: T; cached: boolean }> {
      const owner = vault.owner()
      const own = ++asked
      try {
        const value = await ask()
        if (vault.owner() === owner && own > kept) {
          kept = own
          writing = vault.save('cache', name, value).catch(() => undefined)
          await writing
        }
        return { value, cached: false }
      } catch (error) {
        if (!(error instanceof ApiError) || !error.isTransient) throw error
        const known = await vault.load<T>(name)
        if (!known) throw error
        return { value: known, cached: true }
      }
    },
    /** Also what is still under way is worth nothing any more. */
    forget(): void {
      kept = asked
      const owner = vault.owner()
      void writing.then(() => (vault.owner() === owner ? vault.remove(name) : undefined)).catch(() => undefined)
    },
  }
}

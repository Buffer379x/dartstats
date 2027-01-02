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
  /** One after the other, because encrypting takes its time and the last one has to win. */
  let writing: Promise<unknown> = Promise.resolve()
  const inTurn = (era: string, write: () => Promise<void>) =>
    (writing = writing.then(() => (vault.era() === era ? write() : undefined)).catch(() => undefined))

  return {
    async load(): Promise<{ value: T; cached: boolean }> {
      const era = vault.era()
      const own = ++asked
      try {
        const value = await ask()
        await inTurn(era, async () => {
          if (own <= kept) return
          kept = own
          await vault.save('cache', name, value)
        })
        return { value, cached: false }
      } catch (error) {
        if (!(error instanceof ApiError) || !error.isTransient) throw error
        await writing
        const known = await vault.load<T>(name)
        if (!known) throw error
        return { value: known, cached: true }
      }
    },
    /** Changes what is remembered, if anything is. What the server answers next goes before it. */
    change(next: (value: T) => T): void {
      void inTurn(vault.era(), async () => {
        const known = await vault.load<T>(name)
        if (known) await vault.save('cache', name, next(known))
      })
    },
    /** Also what is still under way is worth nothing any more. */
    forget(): void {
      kept = asked
      void inTurn(vault.era(), () => vault.remove(name))
    },
  }
}

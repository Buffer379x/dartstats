import { isUnsynced, loadAllLocal, loadLocal, saveLocal } from './localMatch'
import { uploadStep } from './upload'

/**
 * Sends matches that were finished offline and are not open right now.
 * Returns how many are still waiting.
 */
export async function uploadPending(): Promise<number> {
  let waiting = 0
  for (const { id } of (await loadAllLocal()).filter(isUnsynced)) {
    const run = async (): Promise<boolean> => {
      for (;;) {
        const match = await loadLocal(id)
        if (!match || !isUnsynced(match)) return true
        if (match.conflict) return false
        const step = await uploadStep(match)
        if (step.type === 'done') return true
        if (step.type === 'retry') return false
        await saveLocal(step.change(match))
      }
    }
    const done = 'locks' in navigator
      ? await navigator.locks.request(`dartstats-match-${id}`, { ifAvailable: true }, (lock) => (lock ? run() : false))
      : await run()
    if (!done) waiting++
  }
  return waiting
}

export async function countUnsynced(): Promise<number> {
  return (await loadAllLocal()).filter(isUnsynced).length
}

import { api } from '../api/endpoints'
import * as vault from '../offline/vault'
import { tryLockMatch } from './lock'
import { fromDetail, isUnsynced, loadAllLocal, loadLocal, removeLocal, saveLocal } from './localMatch'
import { uploadStep } from './upload'

/**
 * Sends matches that were finished offline and are not open right now.
 * Returns how many were sent and how many are still waiting.
 */
export async function uploadPending(): Promise<{ sent: number; waiting: number }> {
  let sent = 0
  let waiting = 0
  const owner = vault.owner()
  for (const { id } of (await loadAllLocal()).filter(isUnsynced)) {
    const run = async (): Promise<boolean> => {
      for (;;) {
        if (vault.takenOver(owner)) return false
        const match = await loadLocal(id)
        if (!match || !isUnsynced(match)) return true
        if (match.conflict) return false
        const step = await uploadStep(match)
        // Somebody else has signed in while waiting. The match belongs to the account before.
        if (vault.takenOver(owner)) return false
        if (step.type === 'done') return true
        if (step.type === 'retry') return false
        if (step.type === 'replaced' && match.outbox.length === 0) {
          await removeLocal(id)
          return true
        }
        await saveLocal(step.change(match))
      }
    }
    const done = await tryLockMatch(id, run)
    if (done) sent++
    else waiting++
  }
  return { sent, waiting }
}

/** Removes the copy of a match the server no longer has. Not while another session uses it. */
export async function dropCopy(id: string): Promise<boolean> {
  const done = await tryLockMatch(id, async () => {
    const match = await loadLocal(id)
    if (!match || isUnsynced(match)) return false
    await removeLocal(id)
    return true
  })
  return done === true
}

/** Replaces the copy of a match by what the server holds, unless this device has gone on with it since. */
async function renewCopy(id: string): Promise<boolean> {
  const server = await api.match(id)
  const done = await tryLockMatch(id, async () => {
    const match = await loadLocal(id)
    if (!match || isUnsynced(match) || match.meta.revision >= server.revision) return false
    await saveLocal({ ...fromDetail(server), claimed: match.claimed })
    return true
  })
  return done === true
}

/**
 * Brings the copies on this device up to date with what happened elsewhere: what was deleted goes,
 * what was played on, finished or aborted is fetched again. Input the server has not got is never
 * touched, nor is a match that is open right now.
 */
export async function refreshCopies(): Promise<{ dropped: number; renewed: number }> {
  const owner = vault.owner()
  const copies = (await loadAllLocal()).filter((m) => !isUnsynced(m))
  let dropped = 0
  let renewed = 0
  for (let i = 0; i < copies.length; i += 500) {
    const part = copies.slice(i, i + 500)
    const revisions = await api.matchRevisions(part.map((m) => m.id))
    for (const { id, meta } of part) {
      if (vault.takenOver(owner)) return { dropped, renewed }
      if (!(id in revisions)) {
        if (await dropCopy(id)) dropped++
      } else if (revisions[id] > meta.revision && (await renewCopy(id))) renewed++
    }
  }
  return { dropped, renewed }
}

export async function countUnsynced(): Promise<number> {
  return (await loadAllLocal()).filter(isUnsynced).length
}

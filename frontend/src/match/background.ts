import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import * as vault from '../offline/vault'
import { tryLockMatch } from './lock'
import { fromDetail, isUnsynced, loadAllLocal, loadLocal, removeLocal, saveLocal, type LocalMatch } from './localMatch'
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
        if (vault.takenOver(owner)) return false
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

/**
 * Whether somebody else may have signed in since. Right before every write: there the vault is that of
 * whoever is signed in then, and everything before it takes its time.
 */
const isStill = (owner: number | null) => owner !== null && vault.owner() === owner

/** Removes the copy of a match the server no longer has. Not while another session uses it: null then. */
export async function dropCopy(id: string, owner = vault.owner()): Promise<boolean | null> {
  return tryLockMatch(id, async () => {
    if (!isStill(owner)) return false
    const match = await loadLocal(id)
    if (!match || isUnsynced(match) || !isStill(owner)) return false
    await removeLocal(id)
    return true
  })
}

/** Replaces the copy of a match by what the server holds, unless this device has gone on with it since. */
async function renewCopy(id: string, owner: number | null): Promise<boolean | null> {
  // While another tab holds it there is no use in fetching it.
  if ((await tryLockMatch(id, () => Promise.resolve(true))) === null) return null
  const server = await api.match(id)
  return tryLockMatch(id, async () => {
    if (!isStill(owner)) return false
    const match = await loadLocal(id)
    if (!match || isUnsynced(match) || match.meta.revision >= server.revision || !isStill(owner)) return false
    await saveLocal({ ...fromDetail(server), claimed: match.claimed })
    return true
  })
}

/** As many copies are fetched at once. A player with thousands of matches may have been given another name. */
const AT_ONCE = 10

/**
 * Brings the copies on this device up to date with what happened elsewhere: what was deleted goes,
 * what was played on, finished or aborted is fetched again, matches still running first. Input the
 * server has not got is never touched, nor is a match that is open right now. `due`: not everything
 * could be looked after, so it has to be called again.
 */
export async function refreshCopies(): Promise<{ dropped: number; renewed: number; due: boolean }> {
  const owner = vault.owner()
  const result = { dropped: 0, renewed: 0, due: false }
  try {
    const copies = (await loadAllLocal()).filter((m) => !isUnsynced(m))
    const old: LocalMatch[] = []
    for (let i = 0; i < copies.length; i += 500) {
      if (!isStill(owner)) return result
      const part = copies.slice(i, i + 500)
      const revisions = await api.matchRevisions(part.map((m) => m.id))
      for (const match of part) {
        if (!(match.id in revisions)) {
          const done = await dropCopy(match.id, owner)
          if (done) result.dropped++
          result.due ||= done === null
        } else if (revisions[match.id] > match.meta.revision) old.push(match)
      }
    }
    old.sort((a, b) => Number(b.meta.status === 'live') - Number(a.meta.status === 'live'))
    result.due ||= old.length > AT_ONCE
    for (const { id } of old.slice(0, AT_ONCE)) {
      if (!isStill(owner)) return result
      try {
        const done = await renewCopy(id, owner)
        if (done) result.renewed++
        result.due ||= done === null
      } catch (error) {
        // Asking again changes nothing. If it is gone by now, the next mark says so.
        if (!(error instanceof ApiError) || error.status === 0 || error.status === 429) throw error
        // One that the server has trouble with does not hold up the others.
        result.due ||= error.isTransient
      }
    }
  } catch (error) {
    // What was done so far has to be shown all the same.
    if (!(error instanceof ApiError)) throw error
    result.due = true
  }
  return result
}

export async function countUnsynced(): Promise<number> {
  return (await loadAllLocal()).filter(isUnsynced).length
}

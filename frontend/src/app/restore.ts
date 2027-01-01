import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import { fmtDateTime } from '../ui/format'

const PAUSE = 1_000
const PATIENCE = 15 * 60_000
/** How long a start without an answer may take until something is to be seen of it. */
const UNSURE = 2 * 60_000

/**
 * Starts restoring and comes back every moment until the server lets people in again: every visit
 * does a part of the work. Nobody is signed in after that, so how it ended shows after signing in.
 * false: it is taking longer than anybody would wait for. It goes on with the next visit.
 */
export async function restoreBackup(start: () => Promise<unknown>, pause = PAUSE, patience = PATIENCE, unsure = UNSURE): Promise<boolean> {
  // Checking a large backup can take longer than a request may. Without an answer nobody knows whether it has begun.
  let lost: ApiError | null = null
  try {
    await start()
  } catch (error) {
    if (!(error instanceof ApiError) || !(error.status === 0 || error.status >= 500)) throw error
    lost = error
  }
  const begun = Date.now()
  for (const end = Date.now() + patience; Date.now() < end; ) {
    try {
      await api.health()
      if (!lost) return true
      if (Date.now() - begun > unsure) throw lost
    } catch (error) {
      if (!(error instanceof ApiError) || error === lost) throw error
      if (error.code === 'maintenance') lost = null
    }
    await new Promise((resolve) => setTimeout(resolve, pause))
  }
  return false
}

/** When a backup was made, from its name: the file itself may be gone by now. */
export function takenAt(name: string): string {
  const [, y, m, d, h, min, s] = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-/.exec(name) ?? []
  return y ? fmtDateTime(`${y}-${m}-${d}T${h}:${min}:${s}Z`) : name
}

import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import { fmtDateTime } from '../ui/format'

const PAUSE = 1_000
const PATIENCE = 15 * 60_000

/**
 * Starts restoring and comes back every moment until the server lets people in again: every visit
 * does a part of the work. Nobody is signed in after that, so how it ended shows after signing in.
 * false: it is taking longer than anybody would wait for. It goes on with the next visit.
 */
export async function restoreBackup(start: () => Promise<unknown>, pause = PAUSE, patience = PATIENCE): Promise<boolean> {
  try {
    await start()
  } catch (error) {
    // Cut off on the way. It may have begun all the same.
    if (!(error instanceof ApiError) || !(error.status === 0 || error.status >= 500)) throw error
  }
  for (const end = Date.now() + patience; Date.now() < end; ) {
    try {
      await api.health()
      return true
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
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

import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { DeploymentRecord } from '../api/types'

export type UpdateResult = 'done' | 'failed' | 'unclear'

const PAUSE = 2_000
const PATIENCE = 5 * 60_000

const key = (d: DeploymentRecord | undefined) => (d ? `${d.at} ${d.version} ${d.status}` : '')

/**
 * Starts the update and waits until the server says how it ended. While it switches, the server
 * answers with errors or not at all, and hosting proxies may cut off the first request. None of
 * that means that the update failed, so only the version and the history count.
 */
export async function installUpdate(
  version: string,
  start: (version: string) => Promise<unknown>,
  pause = PAUSE,
): Promise<UpdateResult> {
  const last = key((await api.admin.updates()).deployments[0])
  try {
    await start(version)
  } catch (error) {
    if (!(error instanceof ApiError) || !(error.status === 0 || error.status >= 500)) throw error
  }
  for (const end = Date.now() + PATIENCE; Date.now() < end; ) {
    try {
      if ((await api.health()).version === version) return 'done'
      const newest = (await api.admin.updates()).deployments[0]
      if (key(newest) !== last && newest.version === version && newest.status === 'failed') return 'failed'
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
    }
    await new Promise((resolve) => setTimeout(resolve, pause))
  }
  return 'unclear'
}

import { beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { DeploymentRecord, UpdateStatus } from '../api/types'
import { installUpdate } from './update'

const api = vi.hoisted(() => ({ health: vi.fn(), admin: { updates: vi.fn() } }))
vi.mock('../api/endpoints', () => ({ api }))

const record = (version: string, status: DeploymentRecord['status'], at: string): DeploymentRecord =>
  ({ version, status, at, previous: null, action: 'deploy', message: null })
const status = (...deployments: DeploymentRecord[]) => ({ deployments }) as unknown as UpdateStatus
const old = record('1.1.0', 'failed', '2027-01-01T10:00:00Z')
const run = (start: () => Promise<unknown>) => installUpdate('1.1.0', start, 1)

beforeEach(() => vi.resetAllMocks())

it('waits through maintenance and lost connections until the new version answers', async () => {
  api.health
    .mockResolvedValueOnce({ status: 'ok', version: '1.0.0' })
    .mockRejectedValueOnce(new ApiError(503, 'maintenance'))
    .mockRejectedValueOnce(new ApiError(0, 'offline'))
    .mockResolvedValue({ status: 'ok', version: '1.1.0' })
  api.admin.updates.mockResolvedValue(status(old))
  await expect(run(() => Promise.reject(new ApiError(504, 'server_error')))).resolves.toBe('done')
})

it('reports a failure only from a new entry of the history', async () => {
  api.health.mockResolvedValue({ status: 'ok', version: '1.0.0' })
  api.admin.updates
    .mockResolvedValueOnce(status(old))
    .mockResolvedValueOnce(status(old))
    .mockResolvedValue(status(record('1.1.0', 'failed', '2027-01-02T10:00:00Z'), old))
  await expect(run(() => Promise.resolve())).resolves.toBe('failed')
  expect(api.admin.updates).toHaveBeenCalledTimes(3)
})

it('passes on a refusal', async () => {
  api.admin.updates.mockResolvedValue(status(old))
  await expect(run(() => Promise.reject(new ApiError(422, 'update_invalid')))).rejects.toThrow('update_invalid')
  expect(api.health).not.toHaveBeenCalled()
})

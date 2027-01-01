import { beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { fmtDateTime } from '../ui/format'
import { restoreBackup, takenAt } from './restore'

const api = vi.hoisted(() => ({ health: vi.fn() }))
vi.mock('../api/endpoints', () => ({ api }))

beforeEach(() => vi.resetAllMocks())

it('comes back until the server lets people in again', async () => {
  api.health
    .mockRejectedValueOnce(new ApiError(503, 'maintenance'))
    .mockRejectedValueOnce(new ApiError(0, 'offline'))
    .mockResolvedValue({ status: 'ok', version: '1.0.0' })
  await expect(restoreBackup(() => Promise.reject(new ApiError(504, 'server_error')), 1)).resolves.toBe(true)
  expect(api.health).toHaveBeenCalledTimes(3)
})

it('does not take the time before the start for the end', async () => {
  const ok = { status: 'ok', version: '1.0.0' }
  const lost = () => Promise.reject(new ApiError(0, 'offline'))
  api.health.mockResolvedValueOnce(ok).mockResolvedValueOnce(ok).mockRejectedValueOnce(new ApiError(503, 'maintenance')).mockResolvedValue(ok)
  await expect(restoreBackup(lost, 1)).resolves.toBe(true)
  expect(api.health).toHaveBeenCalledTimes(4)
  // It never began.
  await expect(restoreBackup(lost, 1, 5_000, 20)).rejects.toThrow('offline')
})

it('passes on a refusal and does not wait for ever', async () => {
  await expect(restoreBackup(() => Promise.reject(new ApiError(422, 'restore_code_wrong')), 1)).rejects.toThrow('restore_code_wrong')
  expect(api.health).not.toHaveBeenCalled()
  api.health.mockRejectedValue(new ApiError(503, 'maintenance'))
  await expect(restoreBackup(() => Promise.resolve(), 1, 20)).resolves.toBe(false)
})

it('tells when a backup was made by its name', () => {
  expect(takenAt('20270101-173609-443316-manual-svtsbv.zip')).toBe(fmtDateTime('2027-01-01T17:36:09Z'))
  expect(takenAt('copied.zip')).toBe('copied.zip')
})

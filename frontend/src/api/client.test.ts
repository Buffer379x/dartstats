import { afterEach, expect, it, vi } from 'vitest'
import { post, signedIn } from './client'

const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => vi.unstubAllGlobals())

it('repeats a request after the token has expired, but not for somebody else who has signed in since', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  fetch.mockResolvedValueOnce(answer(419)).mockResolvedValueOnce(answer(200)).mockResolvedValueOnce(answer(200, { id: 1 }))
  expect(await post('/x')).toEqual({ id: 1 })
  fetch.mockReset()
  fetch.mockResolvedValueOnce(answer(419, { code: 'csrf_mismatch' })).mockImplementationOnce(() => {
    signedIn()
    return Promise.resolve(answer(200))
  })
  await expect(post('/x')).rejects.toMatchObject({ status: 419 })
  expect(fetch).toHaveBeenCalledTimes(2)
})

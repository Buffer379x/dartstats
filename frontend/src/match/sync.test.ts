import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { Me, Player } from '../api/types'
import { deviceId } from '../offline/device'
import * as vault from '../offline/vault'
import { FakeServer } from '../test/fakeServer'
import { countUnsynced, refreshCopies, uploadPending } from './background'
import { loadAllLocal, loadLocal, newLocalMatch, removeLocal, saveLocal } from './localMatch'
import { courseOf, ghostPlayer } from './bots'
import { GhostMovedError, MatchSession } from './session'
import { startMatch as begin } from './startMatch'

const server = vi.hoisted(() => ({ current: null as unknown as FakeServer }))
vi.mock('../api/endpoints', () => ({
  api: new Proxy({}, { get: (_t, name) => (server.current.api as Record<string, unknown>)[name as string] }),
}))

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const OTHER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))
const me = { id: 1, name: 'Ada', playerId: 'ada' } as Me
const player = (id: string): Player => ({ id, name: id, userId: null, type: 'user', isMe: false, canManage: false, archived: false })

async function startMatch(start = 501, tournament?: { id: string; fixture: string }) {
  const match = newLocalMatch({
    me, deviceId: deviceId(), context: 'match',
    config: { mode: 'x01', start, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } },
    sides: [{ name: null, players: [player('ada')] }, { name: null, players: [player('guest')] }],
    newGuests: [{ id: 'guest', name: 'Guest' }, { id: 'unused', name: 'Unused' }],
    tournament,
  })
  await saveLocal(match)
  return match.id
}

const open: MatchSession[] = []
const opened = (session: MatchSession) => void open.push(session)
async function openSession(id: string, waitForLock = true) {
  const session = new MatchSession(id)
  open.push(session)
  await session.start()
  await vi.waitFor(() => expect(session.getView().phase).toBe('ready'))
  if (waitForLock) await vi.waitFor(() => expect(session.getView().canScore).toBe(true))
  return session
}
const total = (session: MatchSession, value: number) =>
  session.score({ participant: session.getView().state?.thrower as string, kind: 'total', total: value })
const synced = (session: MatchSession) => vi.waitFor(() => expect(session.getView().sync).toBe('synced'), 3000)
const stored = (id: string) => server.current.matches.get(id)

beforeEach(async () => {
  server.current = new FakeServer()
  await vault.unlock(1, KEY, 60)
})
afterEach(async () => {
  open.splice(0).forEach((s) => s.stop())
  await vault.wipe()
})

describe('match sync', () => {
  it('keeps nothing of one account under the next, however late an answer comes', async () => {
    for (const inBackground of [true, false]) {
      await vault.unlock(1, KEY, 60)
      const id = await startMatch()
      let answer = () => {}
      server.current.delay = new Promise((resolve) => { answer = resolve })
      const asked = server.current.requests
      const session = inBackground ? null : await openSession(id)
      const upload = inBackground ? uploadPending() : null
      await vi.waitFor(() => expect(server.current.requests).toBeGreaterThan(asked))
      session?.stop()
      await vault.unlock(2, OTHER_KEY, 60)
      answer()
      server.current.delay = null
      await upload
      await new Promise((resolve) => setTimeout(resolve, 50))
      await session?.settled()
      expect(await loadAllLocal()).toEqual([])
      expect(stored(id)).toBeUndefined()
    }
  })

  it('offers what was taken back only where it was taken back', () => {
    const visit = (total: number) => ({ input: { participant: 'a', kind: 'total' as const, total } })
    const before = courseOf([visit(41)])
    // The server sends what was left open as null, and a second time it has another id.
    expect(courseOf([{ input: { ...visit(41).input, bust: false, dartsUsed: null, doubleAttempts: null } }])).toBe(before)
    for (const other of [[visit(61)], [], [visit(41), visit(0)], [visit(41), { input: 'stop' as const }]]) expect(courseOf(other)).not.toBe(before)
  })

  it('refuses a correction that moves the ghost into another leg', async () => {
    const leg = (...visits: string[][]) => ({ date: '2026-12-01T10:00:00Z', result: 4, darts: 4, visits: visits.map((darts) => ({ kind: 'darts' as const, darts })) })
    const match = newLocalMatch({
      me, deviceId: deviceId(), context: 'training', newGuests: [],
      ghost: { kind: 'recent', legs: [leg(['T20', 'M', 'M'], ['D20']), leg(['S20', 'M', 'M'], ['T20', 'D10'])] },
      config: { mode: 'x01', start: 100, in: 'straight', out: 'double', format: { type: 'first_to', legs: 2, sets: 1 } },
      sides: [{ name: null, players: [player('ada')] }, { name: null, players: [ghostPlayer] }],
    })
    await saveLocal(match)
    const session = await openSession(match.id)
    const throws = (...darts: string[]) => session.score({ participant: session.getView().state?.thrower as string, kind: 'darts', darts })
    throws('T20', 'D20')
    throws('S20', 'M', 'M')
    const [own] = session.getView().state!.visits
    expect(() => session.amend(own.eventId, { participant: own.participant, kind: 'darts', darts: ['M', 'M', 'M'] })).toThrow(GhostMovedError)
    expect(session.events).toHaveLength(2)
    // One that leaves the leg where it is goes through.
    session.amend(own.eventId, { participant: own.participant, kind: 'darts', darts: ['S20', 'D20', 'D20'] })
    expect(session.events).toHaveLength(3)
  })

  it('fetches the legs of the ghost for a copy of an older version', async () => {
    const ghost = { kind: 'best' as const, legs: [{ date: '2026-12-01T10:00:00Z', result: 1, darts: 1, visits: [{ kind: 'darts' as const, darts: ['D20'] }] }] }
    const match = newLocalMatch({
      me, deviceId: deviceId(), context: 'training', newGuests: [], ghost,
      config: { mode: 'x01', start: 40, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } },
      sides: [{ name: null, players: [player('ada')] }, { name: null, players: [ghostPlayer] }],
    })
    await saveLocal(match)
    const first = await openSession(match.id)
    await synced(first)
    first.stop()
    await first.settled()
    await saveLocal({ ...first.getView().match!, ghost: undefined })
    const second = await openSession(match.id)
    await vi.waitFor(() => expect(second.getView().match?.ghost).toEqual(ghost))
  })

  it('takes the legs of the ghost to the device that takes over', async () => {
    const ghost = { kind: 'best' as const, legs: [{ date: '2026-12-01T10:00:00Z', result: 1, darts: 1, visits: [{ kind: 'darts' as const, darts: ['D20'] }] }] }
    const match = newLocalMatch({
      me, deviceId: deviceId(), context: 'training', newGuests: [], ghost,
      config: { mode: 'x01', start: 40, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } },
      sides: [{ name: null, players: [player('ada')] }, { name: null, players: [player('ghost')] }],
    })
    await saveLocal(match)
    const first = await openSession(match.id)
    total(first, 2)
    await synced(first)
    expect(first.getView().match?.ghost).toEqual(ghost)
    expect(first.getView().match?.meta).not.toHaveProperty('ghost')
    first.stop()
    await first.settled()
    // Nothing of it is left here, like on another device.
    await removeLocal(match.id)
    const second = await openSession(match.id)
    expect(second.getView().match?.ghost).toEqual(ghost)
    expect(second.getView().match?.meta).not.toHaveProperty('ghost')
  })

  it('uploads guests, match and entries once', async () => {
    const id = await startMatch()
    const session = await openSession(id)
    total(session, 60)
    total(session, 45)
    session.undo()
    await synced(session)
    expect([...server.current.guests.keys()]).toEqual(['guest'])
    expect(stored(id)?.events.map((e) => e.type)).toEqual(['visit', 'visit', 'undo'])
    expect(session.getView().state?.sides.map((s) => s.points)).toEqual([441, 501])
  })

  it('forgets copies of matches deleted elsewhere, but no input of its own', async () => {
    const [gone, kept, unsent] = [await startMatch(), await startMatch(), await startMatch()]
    for (const id of [gone, kept, unsent]) {
      const session = await openSession(id)
      await synced(session)
      if (id === unsent) {
        server.current.online = false
        total(session, 60)
        await session.settled()
      }
      session.stop()
    }
    server.current.online = true
    const never = await startMatch()
    server.current.matches.delete(gone)
    server.current.matches.delete(unsent)
    await vi.waitFor(async () => expect((await refreshCopies()).dropped).toBe(1))
    expect((await loadAllLocal()).map((m) => m.id).sort()).toEqual([kept, unsent, never].sort())
    server.current.online = false
    expect(await refreshCopies()).toEqual({ dropped: 0, renewed: 0, due: true })
  })

  it('fetches what was finished or aborted elsewhere, but leaves input of its own alone', async () => {
    const [over, unsent] = [await startMatch(), await startMatch()]
    for (const id of [over, unsent]) {
      const session = await openSession(id)
      await synced(session)
      if (id === unsent) {
        server.current.online = false
        total(session, 60)
        await session.settled()
      }
      session.stop()
    }
    server.current.online = true
    for (const id of [over, unsent]) {
      const match = server.current.matches.get(id)!
      Object.assign(match, { status: 'aborted', revision: match.revision + 1 })
    }
    await vi.waitFor(async () => expect((await refreshCopies()).renewed).toBe(1))
    expect((await loadLocal(over))?.meta.status).toBe('aborted')
    expect((await loadLocal(unsent))?.meta.status).toBe('live')
    expect((await loadLocal(unsent))?.outbox).toHaveLength(1)
    // Nothing is fetched twice.
    expect(await refreshCopies()).toEqual({ dropped: 0, renewed: 0, due: false })
  })

  it('looks after many old copies bit by bit, those still running first, and tells what was done before a failure', async () => {
    const ids: string[] = []
    for (let i = 0; i < 13; i++) {
      const id = await startMatch()
      const session = await openSession(id)
      await synced(session)
      session.stop()
      await vi.waitFor(async () => expect((await loadLocal(id))?.create).toBeNull())
      const match = server.current.matches.get(id)!
      Object.assign(match, { revision: match.revision + 1 })
      if (i < 12) await saveLocal({ ...(await loadLocal(id))!, meta: { ...(await loadLocal(id))!.meta, status: 'finished' } })
      ids.push(id)
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
    server.current.matches.delete(ids[0])
    const fetched: string[] = []
    const { match } = server.current.api
    server.current.api.match = (id) => {
      fetched.push(id)
      if (fetched.length === 3) throw new ApiError(0, 'offline')
      return match!(id)
    }
    expect(await refreshCopies()).toEqual({ dropped: 1, renewed: 2, due: true })
    expect(fetched[0]).toBe(ids[12])
    expect(await refreshCopies()).toEqual({ dropped: 0, renewed: 10, due: false })
    for (const id of ids.slice(1)) expect((await loadLocal(id))?.meta.revision).toBe(server.current.matches.get(id)!.revision)
  })

  it('leaves the copies of another account alone that signs in meanwhile', async () => {
    for (const gone of [true, false]) {
      await vault.unlock(1, KEY, 60)
      const id = await startMatch()
      const session = await openSession(id)
      await synced(session)
      session.stop()
      await new Promise((resolve) => setTimeout(resolve, 20))
      const match = server.current.matches.get(id)!
      const own = (await loadLocal(id))!
      // The other one has a copy of the same match.
      await vault.unlock(2, OTHER_KEY, 60)
      const visit = { participant: own.meta.sides[0].members[0].id, kind: 'total' as const, total: 60 }
      await saveLocal({ ...own, outbox: [{ id: crypto.randomUUID(), type: 'visit', payload: visit, createdAt: new Date().toISOString() }] })
      await vault.unlock(1, KEY, 60)
      await saveLocal(own)
      if (gone) server.current.matches.delete(id)
      else Object.assign(match, { revision: match.revision + 1 })

      // Between reading the copy and writing it somebody else signs in.
      const decrypt = crypto.subtle.decrypt.bind(crypto.subtle)
      let reads = 0
      const spy = vi.spyOn(crypto.subtle, 'decrypt').mockImplementation(async (...args) => {
        const plain = await decrypt(...(args as Parameters<typeof decrypt>))
        if (++reads === 2) await vault.unlock(2, OTHER_KEY, 60)
        return plain
      })
      expect(await refreshCopies()).toMatchObject({ dropped: 0, renewed: 0 })
      spy.mockRestore()
      expect(vault.owner()).toBe(2)
      expect(await loadLocal(id)).toMatchObject({ meta: { revision: own.meta.revision }, outbox: [{ payload: visit }] })
      await vault.wipe()
    }
  })

  it('keeps input that was made while the server said the match is gone', async () => {
    const id = await startMatch()
    const first = await openSession(id)
    await synced(first)
    first.stop()
    let answer = () => {}
    const asked = new Promise<void>((resolve) => (answer = resolve))
    server.current.api.matchChanges = () => asked.then(() => Promise.reject(new ApiError(404, 'not_found')))
    server.current.matches.delete(id)
    const session = new MatchSession(id)
    open.push(session)
    void session.start()
    await vi.waitFor(() => expect(session.getView().canScore).toBe(true))
    total(session, 60)
    answer()
    await vi.waitFor(() => expect(session.getView().sync).toBe('conflict'))
    expect(session.getView().state?.visits).toHaveLength(1)
    expect(await countUnsynced()).toBe(1)
  })

  it('does not book twice when a response is lost', async () => {
    const id = await startMatch()
    const session = await openSession(id)
    await synced(session)
    server.current.loseNextResponse = true
    total(session, 60)
    await vi.waitFor(() => expect(session.getView().sync).toBe('offline'))
    expect(stored(id)?.version).toBe(1)
    total(session, 45)
    await session.flush()
    expect(stored(id)?.version).toBe(2)
    expect(session.getView().match?.outbox).toHaveLength(0)
  })

  /** Answers of the requests started from now on wait until the returned function is called. */
  const holdAnswers = () => {
    let release = () => {}
    server.current.delay = new Promise((resolve) => (release = resolve))
    return release
  }
  const requested = (count: number) => vi.waitFor(() => expect(server.current.requests).toBe(count))

  it('keeps input when an older request for the match answers late', async () => {
    const id = await startMatch()
    const first = await openSession(id)
    await synced(first)
    first.stop()
    await first.settled()
    await removeLocal(id)

    server.current.online = false
    const session = new MatchSession(id)
    open.push(session)
    await session.start()
    expect(session.getView().phase).toBe('error')
    server.current.online = true
    const before = server.current.requests
    const slow = holdAnswers()
    session.retry()
    await requested(before + 1)
    server.current.delay = null
    session.retry()
    await vi.waitFor(() => expect(session.getView().canScore).toBe(true))
    server.current.online = false
    total(session, 60)
    slow()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(session.getView().match?.outbox).toHaveLength(1)
    expect(session.getView().state?.sides[0].points).toBe(441)
  })

  it('does not go back to older scorekeepers when an upload answers late', async () => {
    const id = await startMatch()
    const session = await openSession(id)
    await synced(session)
    const before = server.current.requests
    const slow = holdAnswers()
    total(session, 60)
    await requested(before + 1)
    server.current.delay = null
    const saved = Object.assign(stored(id)!, { scorekeepers: [7], revision: stored(id)!.revision + 1 })
    session.setScorekeepers(structuredClone(saved))
    slow()
    await synced(session)
    expect(session.getView().match).toMatchObject({ outbox: [], meta: { scorekeepers: [7] } })
  })

  it('survives closing the app offline and uploads later', async () => {
    server.current.online = false
    const id = await startMatch(100)
    const first = await openSession(id)
    total(first, 60)
    total(first, 26)
    await first.settled()
    first.stop()
    vault.forgetForTest()

    expect(await vault.resume()).toBe(1)
    const second = await openSession(id)
    expect(second.getView().state?.sides.map((s) => s.points)).toEqual([40, 74])
    second.score({ participant: second.getView().state?.thrower as string, kind: 'darts', darts: ['D20'] })
    await second.settled()
    second.stop()

    expect(await countUnsynced()).toBe(1)
    server.current.online = true
    await vi.waitFor(async () => expect((await uploadPending()).waiting).toBe(0))
    expect(stored(id)).toMatchObject({ status: 'finished', winner: 0, version: 3 })
    expect(await countUnsynced()).toBe(0)
  })

  it('stops a stale device after a takeover and keeps its input until decided', async () => {
    const id = await startMatch()
    const session = await openSession(id)
    total(session, 60)
    await synced(session)
    server.current.online = false
    total(session, 100)
    await vi.waitFor(() => expect(session.getView().sync).toBe('offline'))
    server.current.online = true
    await server.current.api.claimMatch?.(id, 'other-device')
    await session.flush()
    expect(session.getView()).toMatchObject({ sync: 'conflict', canScore: false })
    expect(session.getView().match?.conflict?.reason).toBe('lease_lost')
    expect(stored(id)?.version).toBe(1)

    // Nobody scored on the other device: taking over again keeps the entry.
    await session.claim()
    await synced(session)
    expect(stored(id)?.version).toBe(2)
    expect(session.getView().canScore).toBe(true)
  })

  it('keeps the rest when taking over again after a lost response', async () => {
    const id = await startMatch()
    const session = await openSession(id)
    await synced(session)
    server.current.loseNextResponse = true
    total(session, 60)
    await vi.waitFor(() => expect(session.getView().sync).toBe('offline'))
    server.current.online = false
    total(session, 45)
    server.current.online = true
    await server.current.api.claimMatch?.(id, 'other-device')
    await session.flush()
    expect(session.getView().match?.conflict?.reason).toBe('lease_lost')
    // The server has the first of the two already, and nobody else has entered anything.
    await session.claim()
    await synced(session)
    expect(session.getView().match?.conflict).toBeNull()
    expect(stored(id)?.version).toBe(2)
  })

  it('drops local input when the server moved on', async () => {
    const id = await startMatch()
    const session = await openSession(id)
    await synced(session)
    server.current.online = false
    total(session, 100)
    await vi.waitFor(() => expect(session.getView().sync).toBe('offline'))
    server.current.online = true
    const match = await server.current.api.claimMatch?.(id, 'other-device')
    await server.current.api.appendEvents?.(id, {
      deviceId: 'other-device', leaseEpoch: 2, baseVersion: 0,
      events: [{ id: 'x', type: 'visit', createdAt: '', payload: { participant: match!.sides[0].members[0].id, kind: 'total', total: 26 } }],
    })
    await session.flush()
    await session.discardLocal()
    expect(session.getView().state?.sides[0].points).toBe(475)
    expect(session.getView()).toMatchObject({ canScore: false, canClaim: true, sync: 'synced' })
  })

  it('keeps unsent input when taking over after others scored', async () => {
    const id = await startMatch()
    const session = await openSession(id)
    await synced(session)
    server.current.online = false
    total(session, 100)
    await vi.waitFor(() => expect(session.getView().sync).toBe('offline'))
    server.current.online = true
    const match = await server.current.api.claimMatch?.(id, 'other-device')
    await server.current.api.appendEvents?.(id, {
      deviceId: 'other-device', leaseEpoch: 2, baseVersion: 0,
      events: [{ id: 'x', type: 'visit', createdAt: '', payload: { participant: match!.sides[0].members[0].id, kind: 'total', total: 26 } }],
    })
    await session.flush()
    await session.claim()
    expect(session.getView().match?.conflict?.reason).toBe('version_conflict')
    expect(session.getView().match?.outbox).toHaveLength(1)
    await session.discardLocal()
    expect(session.getView().canScore).toBe(true)
    expect(session.getView().state?.sides[0].points).toBe(475)
  })

  it('does not lose input when an answer arrives after the match was left and reopened', async () => {
    const id = await startMatch()
    const first = await openSession(id)
    await synced(first)
    let answer = () => undefined as void
    server.current.delay = new Promise((resolve) => (answer = resolve))
    total(first, 60)
    const upload = first.flush()
    await first.settled()
    first.stop()
    const second = await openSession(id, false)
    // The first session still owns the match, so nothing newer can be overwritten.
    expect(second.getView().canScore).toBe(false)
    answer()
    await upload
    await vi.waitFor(() => expect(second.getView().canScore).toBe(true))
    total(second, 45)
    await synced(second)
    expect(stored(id)?.version).toBe(2)
    expect(second.getView().state?.sides.map((s) => s.points)).toEqual([441, 456])
  })

  it('uploads right away when the lock arrives after the first sync', async () => {
    server.current.online = false
    const id = await startMatch()
    const first = await openSession(id)
    total(first, 60)
    await first.settled()
    const waiting = await openSession(id, false)
    await new Promise((resolve) => setTimeout(resolve, 50))
    server.current.online = true
    first.stop()
    await vi.waitFor(() => expect(stored(id)?.version).toBe(1), 1000)
    expect(waiting.getView().canScore).toBe(true)
  })

  it('does not bring a match back that another session deleted', async () => {
    server.current.online = false
    const id = await startMatch()
    const first = await openSession(id)
    total(first, 60)
    await first.settled()
    const waiting = await openSession(id, false)
    await first.abort()
    await vi.waitFor(() => expect(waiting.getView().phase).toBe('missing'))
    await waiting.settled()
    // Another sync must not turn this into a connection error.
    window.dispatchEvent(new Event('online'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(waiting.getView().phase).toBe('missing')
    expect(await countUnsynced()).toBe(0)
  })

  it('does not write for an account that signed out in another tab', async () => {
    const pending = vault.save('match', 'match:1', { a: 1 }, true)
    await pending
    const request = indexedDB.open('dartstats')
    const db = await new Promise<IDBDatabase>((resolve) => (request.onsuccess = () => resolve(request.result)))
    const tx = db.transaction('keys', 'readwrite')
    tx.objectStore('keys').clear()
    await new Promise((resolve) => (tx.oncomplete = resolve))
    await expect(vault.save('match', 'match:2', { a: 2 }, true)).rejects.toThrow()
  })

  it('keeps a match whose tournament the server does not know', async () => {
    server.current.older = true
    const session = await openSession(await startMatch(501, { id: 'cup', fixture: 'r1-1' }))
    total(session, 60)
    await synced(session)
    expect(session.getView().match?.meta).toMatchObject({ version: 1, tournament: null })
  })

  it('keeps the tournament on a server that only does not know who enters', async () => {
    server.current.beforeRemote = true
    const match = newLocalMatch({
      me, deviceId: deviceId(), context: 'match', remote: true, tournament: { id: 'cup', fixture: 'r1-1' }, newGuests: [],
      config: { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } },
      sides: [{ name: null, players: [player('ada')] }, { name: null, players: [player('ben')] }],
    })
    await saveLocal(match)
    const session = await openSession(match.id)
    await synced(session)
    expect(session.getView().match?.meta).toMatchObject({ remote: false, tournament: { id: 'cup' } })
  })

  it('begins a rematch once, whoever asks for it', async () => {
    const config = { mode: 'x01', start: 101, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } } as const
    const sides = ['ada', 'ben'].map((id) => ({ name: null, players: [player(id)] }))
    const before = await begin({ me, config, context: 'match', sides, remote: true })
    const session = await openSession(before)
    session.score({ participant: session.getView().state?.thrower as string, kind: 'total', total: 101, dartsUsed: 2 })
    await synced(session)

    const again = () => begin({ me, config, context: 'match', sides, remote: true, rematchOf: before })
    const first = await again()
    expect(stored(first)?.status).toBe('live')
    // Without a tap: whoever still looks at the result learns of it.
    await vi.waitFor(() => expect(session.getView().match?.meta.rematch).toBe(first), 7000)
    expect(await again()).toBe(first)
    expect((await loadAllLocal()).map((m) => m.id).sort()).toEqual([before, first].sort())

    // Begun without a connection: whoever has not thrown yet goes on in the other one,
    server.current.online = false
    const idle = await openSession(await again(), false)
    expect(idle.id).not.toBe(first)
    server.current.online = true
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(idle.getView().movedTo).toBe(first), 3000)
    expect(await loadAllLocal()).toHaveLength(2)
    server.current.online = false
    const closed = await again()
    server.current.online = true
    await uploadPending()
    expect((await loadAllLocal()).map((m) => m.id)).not.toContain(closed)

    // and for everybody else it is an ordinary match then, so that nothing is lost.
    server.current.online = false
    const offline = await again()
    // Begun before the others were asked first. Now nobody throws until the server knows of it.
    const copy = (await loadLocal(offline))!
    expect(copy.meta.waiting).toBe(true)
    await saveLocal({ ...copy, invite: undefined, meta: { ...copy.meta, waiting: false } })
    const later = await openSession(offline)
    total(later, 60)
    // A version from before sends all of this.
    expect(later.getView().match?.create).not.toHaveProperty('rematchOf')
    server.current.online = true
    document.dispatchEvent(new Event('visibilitychange'))
    await synced(later)
    expect(stored(offline)?.version).toBe(1)
  }, 15_000)

  it('does not write over what another tab has entered into a new rematch', async () => {
    const config = { mode: 'x01', start: 101, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } } as const
    const sides = ['ada', 'ben'].map((id) => ({ name: null, players: [player(id)] }))
    const before = await begin({ me, config, context: 'match', sides, remote: true })
    await uploadPending()
    let answer = () => {}
    server.current.delay = new Promise((resolve) => (answer = resolve))
    const slow = begin({ me, config, context: 'match', sides, remote: true, rematchOf: before })
    await vi.waitFor(() => expect(stored(before)?.rematch).toBeTruthy())
    server.current.delay = null
    const other = await openSession(stored(before)?.rematch as string)
    server.current.online = false
    total(other, 60)
    await other.settled()
    answer()
    expect(await slow).toBe(other.id)
    expect((await loadAllLocal()).find((m) => m.id === other.id)?.outbox).toHaveLength(1)
  })

  describe('when everybody enters their own visits', () => {
    /** The friend's device. Of other accounts the server does not tell the device. */
    const friend = null as unknown as string
    const friendClaims = (id: string) => server.current.api.claimMatch!(id, friend)
    const friendThrows = async (id: string, value: number) => {
      const { leaseEpoch, version, sides } = stored(id)!
      await server.current.api.appendEvents!(id, {
        deviceId: friend, leaseEpoch, baseVersion: version,
        events: [{
          id: crypto.randomUUID(), createdAt: new Date().toISOString(), type: 'visit',
          payload: { participant: sides[1].members[0].id, kind: 'total', total: value },
        }],
      })
    }
    const start = async () => {
      const match = newLocalMatch({
        me, deviceId: deviceId(), context: 'match', remote: true,
        config: { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } },
        sides: [{ name: null, players: [player('ada')] }, { name: null, players: [player('ben')] }],
        newGuests: [],
      })
      await saveLocal(match)
      const session = new MatchSession(match.id, me)
      open.push(session)
      await session.start()
      await vi.waitFor(() => expect(session.getView().canScore).toBe(true))
      total(session, 60)
      await synced(session)
      return { id: match.id, session }
    }

    it('waits until the others have accepted', async () => {
      server.current.accepts = false
      const config = { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } } as const
      const sides = ['ada', 'ben'].map((id) => ({ name: null, players: [player(id)] }))
      const open = async (id: string, who: { id: number; playerId: string }) => {
        const session = new MatchSession(id, who)
        opened(session)
        await session.start()
        await synced(session)
        return session
      }
      const id = await begin({ me, config, context: 'match', sides, remote: true })
      // A version from before sends all of this.
      expect((await loadLocal(id))?.create).not.toHaveProperty('invite')
      const host = await open(id, me)
      expect(stored(id)).toMatchObject({ waiting: true })
      expect(host.getView()).toMatchObject({ canScore: false, canClaim: false, turn: null })
      expect(() => total(host, 60)).toThrow()
      await server.current.api.setParticipation!(id, 'accepted')
      host.retry()
      await vi.waitFor(() => expect(host.getView()).toMatchObject({ canScore: true, turn: 'own' }))

      // One no ends it, and whoever said so sees that at once.
      const second = await open(await begin({ me, config, context: 'match', sides, remote: true }), { id: 2, playerId: 'ben' })
      await second.answer('declined')
      expect(second.getView().match?.meta.status).toBe('aborted')
    })

    it('withdraws an invitation although it was never told that the others have it', async () => {
      server.current.accepts = false
      const config = { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } } as const
      const sides = ['ada', 'ben'].map((id) => ({ name: null, players: [player(id)] }))
      const id = await begin({ me, config, context: 'match', sides, remote: true })
      server.current.loseNextResponse = true
      await uploadPending()
      expect(stored(id)?.status).toBe('live')
      server.current.online = false
      const session = await openSession(id, false)
      expect(session.getView().match?.create).not.toBeNull()
      await expect(session.abort()).rejects.toThrow('offline')
      expect(await loadLocal(id)).toBeTruthy()
      server.current.online = true
      await session.abort()
      expect(stored(id)?.status).toBe('aborted')
      expect(session.getView().match?.meta.status).toBe('aborted')
    })

    it('takes the others home from the result, and only from there', async () => {
      const { id, session } = await start()
      await session.close()
      // A result that has not arrived yet is sent before.
      Object.assign(stored(id)!, { status: 'finished', revision: stored(id)!.revision + 1 })
      // A copy of it says nothing about what has just happened.
      server.current.online = false
      const other = await openSession(id, false)
      expect(other.getView().fresh).toBe(false)
      server.current.online = true
      other.retry()
      await vi.waitFor(() => expect(other.getView().fresh).toBe(true))
      expect(other.getView().match?.meta.closed).toBe(true)
      const calls = vi.spyOn(server.current.api, 'closeMatch')
      await other.close()
      expect(calls).not.toHaveBeenCalled()
    })

    it('begins at once on a server that cannot ask', async () => {
      server.current.beforeInvitations = true
      const { id, session } = await start()
      expect(stored(id)).toMatchObject({ remote: true, version: 1 })
      expect(session.getView().turn).toBe('other')
    })

    it('passes the input on and gets it back with the next turn', async () => {
      const { id, session } = await start()
      expect(session.getView()).toMatchObject({ turn: 'other', canScore: false })
      await friendClaims(id)
      await friendThrows(id, 45)
      session.retry()
      await vi.waitFor(() => expect(session.getView()).toMatchObject({ turn: 'own', canScore: true }))
      expect(stored(id)!.controllerDeviceId).toBe(deviceId())
      // Once per turn: whoever takes it away on purpose keeps it.
      await friendClaims(id)
      session.retry()
      await vi.waitFor(() => expect(session.getView().canScore).toBe(false))
      session.retry()
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(stored(id)!.controllerDeviceId).toBe(friend)
      await session.enterForOthers()
      expect(session.getView().canScore).toBe(true)
    })

    it('takes the own visit back while the friend is to throw', async () => {
      const { id, session } = await start()
      await friendClaims(id)
      expect(await session.takeBack(1)).toBe(true)
      expect(session.getView()).toMatchObject({ turn: 'own', canScore: true, state: { visits: [] } })
      total(session, 100)
      await synced(session)
      expect(stored(id)!.version).toBe(3)
      // Unless the friend has thrown already.
      await friendClaims(id)
      await friendThrows(id, 45)
      expect(await session.takeBack(1)).toBe(false)
      expect(stored(id)!.version).toBe(4)
    })

    it('leaves the turn to whoever has it on purpose, even after a reload', async () => {
      const { id, session } = await start()
      await friendClaims(id)
      await friendThrows(id, 45)
      session.retry()
      await vi.waitFor(() => expect(session.getView().canScore).toBe(true))
      await session.settled()
      session.stop()
      await session.settled()
      await friendClaims(id)
      const again = new MatchSession(id, me)
      open.push(again)
      await again.start()
      await vi.waitFor(() => expect(again.getView().turn).toBe('own'))
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(stored(id)!.controllerDeviceId).toBe(friend)
    })

    it('does not take over what has changed in the meantime', async () => {
      const { id, session } = await start()
      await friendClaims(id)
      await friendThrows(id, 45)
      const { leaseEpoch } = stored(id)!
      // This device has not heard of the visit yet: it must not enter the next one for the friend.
      expect(await session.enterForOthers()).toBe(false)
      expect(stored(id)!.leaseEpoch).toBe(leaseEpoch)
      await vi.waitFor(() => expect(session.getView()).toMatchObject({ turn: 'own', canScore: true }))
    })

    it('goes on as an ordinary match on a server that was set back', async () => {
      const { id, session } = await start()
      server.current.beforeRemote = true
      delete (stored(id) as { remote?: boolean }).remote
      expect(await session.enterForOthers()).toBe(false)
      expect(session.getView()).toMatchObject({ turn: null, canScore: true })
      total(session, 26)
      await synced(session)
      expect(stored(id)!.version).toBe(2)
    })

    it('does not go back behind what came while taking over', async () => {
      const { id, session } = await start()
      let answer = () => {}
      server.current.delay = new Promise((resolve) => { answer = resolve })
      const asked = server.current.requests
      const late = session.enterForOthers()
      await vi.waitFor(() => expect(server.current.requests).toBeGreaterThan(asked))
      server.current.delay = null
      await friendClaims(id)
      await friendThrows(id, 45)
      session.retry()
      await vi.waitFor(() => expect(session.getView().match!.meta.version).toBe(2))
      answer()
      expect(await late).toBe(false)
      expect(session.getView().match!.meta.version).toBe(2)
    })

    it('does not take anything for a tab that may not enter', async () => {
      const { id, session } = await start()
      await friendClaims(id)
      const second = new MatchSession(id, me)
      open.push(second)
      await second.start()
      await vi.waitFor(() => expect(second.getView().otherTab).toBe(true))
      expect(await second.takeBack(1)).toBe(false)
      expect(stored(id)!.controllerDeviceId).toBe(friend)
      expect(session.getView().otherTab).toBe(false)
    })

    it('keeps the turns when the end is taken back offline', async () => {
      const match = newLocalMatch({
        me, deviceId: deviceId(), context: 'match', remote: true, newGuests: [],
        config: { mode: 'x01', start: 101, in: 'straight', out: 'straight', format: { type: 'first_to', legs: 1, sets: 1 } },
        sides: [{ name: null, players: [player('ada')] }, { name: null, players: [player('ben')] }],
      })
      await saveLocal(match)
      const session = new MatchSession(match.id, me)
      open.push(session)
      await session.start()
      await vi.waitFor(() => expect(session.getView().canScore).toBe(true))
      session.score({ participant: session.getView().state?.thrower as string, kind: 'darts', darts: ['T20', 'S1', 'D20'] })
      await synced(session)
      expect(stored(match.id)!.status).toBe('finished')
      server.current.online = false
      session.undo()
      expect(session.getView()).toMatchObject({ turn: 'own', canScore: true })
      total(session, 60)
      expect(session.getView()).toMatchObject({ turn: 'other', canScore: false })
    })

    it('does not take the turn in the background', async () => {
      const { id, session } = await start()
      await friendClaims(id)
      await friendThrows(id, 45)
      const { leaseEpoch } = stored(id)!
      let answer = () => {}
      server.current.delay = new Promise((resolve) => { answer = resolve })
      const asked = server.current.requests
      session.retry()
      await vi.waitFor(() => expect(server.current.requests).toBeGreaterThan(asked))
      const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      answer()
      server.current.delay = null
      await vi.waitFor(() => expect(session.getView().turn).toBe('own'))
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(stored(id)!.leaseEpoch).toBe(leaseEpoch)
      visible.mockRestore()
      session.retry()
      await vi.waitFor(() => expect(session.getView().canScore).toBe(true))
    })

    it('enters for somebody whose device is switched off', async () => {
      const { id, session } = await start()
      await session.enterForOthers()
      total(session, 26)
      await synced(session)
      expect(session.getView()).toMatchObject({ turn: 'own', canScore: true })
      expect(stored(id)!.version).toBe(2)
    })
  })

  it('can discard a match the server refuses to create', async () => {
    const id = await startMatch()
    server.current.refuse = true
    const session = await openSession(id, false)
    await vi.waitFor(() => expect(session.getView().sync).toBe('conflict'))
    await session.discardLocal()
    expect(session.getView().phase).toBe('missing')
    expect(await countUnsynced()).toBe(0)
  })

  it('says so when input cannot be stored on the device', async () => {
    const session = await openSession(await startMatch())
    await synced(session)
    server.current.online = false
    const save = vi.spyOn(vault, 'save').mockRejectedValue(new Error('quota'))
    total(session, 60)
    expect(await session.settled()).toBe(false)
    expect(session.getView().storageFailed).toBe(true)
    save.mockRestore()
    total(session, 45)
    expect(await session.settled()).toBe(true)
    expect(session.getView().storageFailed).toBe(false)
  })

  it('shows those who watch that the end was taken back', async () => {
    const id = await startMatch(40)
    const session = await openSession(id)
    session.score({ participant: session.getView().state?.thrower as string, kind: 'darts', darts: ['D20'] })
    await synced(session)
    session.stop()
    await session.settled()
    await removeLocal(id)
    const match = stored(id)!
    match.controllerDeviceId = 'another'
    const watching = await openSession(id, false)
    expect(watching.getView().state?.status).toBe('finished')
    void server.current.api.appendEvents!(id, {
      deviceId: 'another', leaseEpoch: match.leaseEpoch, baseVersion: match.version,
      events: [{ id: 'undo', type: 'undo', payload: {}, createdAt: new Date().toISOString() }],
    })
    await vi.waitFor(() => expect(watching.getView().state?.status).toBe('live'), 8000)
  }, 10_000)

  it('rejects invalid input without storing it', async () => {
    const session = await openSession(await startMatch())
    expect(() => total(session, 179)).toThrow('impossible_total')
    expect(session.events).toHaveLength(0)
  })
})

describe('vault', () => {
  const raw = async () => {
    const request = indexedDB.open('dartstats')
    const db = await new Promise<IDBDatabase>((resolve) => (request.onsuccess = () => resolve(request.result)))
    const all = db.transaction('records').objectStore('records').getAll()
    return new Promise<vault.VaultRecord[]>((resolve) => (all.onsuccess = () => resolve(all.result as vault.VaultRecord[])))
  }

  it('stores nothing in clear text', async () => {
    await vault.save('cache', 'me', { name: 'Ada Lovelace' })
    const [record] = await raw()
    expect(new TextDecoder().decode(record.sealed.data)).not.toContain('Lovelace')
  })

  it('keeps only unsynced matches after the session expired, readable after sign-in', async () => {
    await vault.save('cache', 'me', { name: 'Ada' })
    await vault.save('match', 'match:1', { a: 1 }, true)
    await vault.lock()
    expect((await raw()).map((r) => r.id)).toEqual(['1:match:1'])
    await expect(vault.load('match:1')).rejects.toThrow()
    expect(await vault.resume()).toBeNull()
    await vault.unlock(2, OTHER_KEY, 60)
    expect(await vault.load('match:1')).toBeNull()
    await vault.unlock(1, KEY, 60)
    expect(await vault.load('match:1')).toEqual({ a: 1 })
  })

  it('keeps the records of two accounts apart', async () => {
    await vault.save('match', 'match:1', { by: 'ada' }, true)
    await vault.lock()
    await vault.unlock(2, OTHER_KEY, 60)
    await vault.save('match', 'match:1', { by: 'ben' })
    await vault.wipe()
    await vault.unlock(1, KEY, 60)
    expect(await vault.load('match:1')).toEqual({ by: 'ada' })
  })

  it('locks itself when the session lifetime has passed offline', async () => {
    await vault.unlock(1, KEY, -1)
    vault.forgetForTest()
    expect(await vault.resume()).toBeNull()
  })

  it('removes everything on sign-out', async () => {
    await vault.save('match', 'match:1', { a: 1 }, true)
    await vault.wipe()
    expect(await raw()).toHaveLength(0)
  })
})

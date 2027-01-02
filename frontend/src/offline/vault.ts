import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

/**
 * Encrypted storage on this device. Everything personal is AES-GCM encrypted with
 * a key the server hands out after sign-in. The key is kept non-extractable next to
 * the data while the session is valid, so matches survive closing the app offline.
 * lock() drops the key: records stay, but nobody can read them until the same user
 * signs in again. wipe() removes the records as well.
 */

interface Sealed {
  iv: Uint8Array<ArrayBuffer>
  data: ArrayBuffer
}

export interface VaultRecord {
  /** `userId:name`, so accounts on a shared device never overwrite each other. */
  id: string
  userId: number
  kind: 'match' | 'cache'
  /** Holds input the server does not have yet. Never delete without asking. */
  unsynced: boolean
  sealed: Sealed
}

interface KeyRecord {
  id: 'key'
  key: CryptoKey
  userId: number
  /** Until when the device may be used without reaching the server. */
  validUntil: number
}

interface Schema extends DBSchema {
  keys: { key: string; value: KeyRecord }
  records: { key: string; value: VaultRecord }
}

let database: Promise<IDBPDatabase<Schema>> | null = null
let active: KeyRecord | null = null
const saving = new Set<Promise<void>>()
/** Counts how often the cache was emptied. */
let emptied = 0

function db() {
  database ??= openDB<Schema>('dartstats', 1, {
    upgrade(d) {
      d.createObjectStore('keys', { keyPath: 'id' })
      d.createObjectStore('records', { keyPath: 'id' })
    },
    terminated() {
      database = null
    },
  })
  return database
}

/** After every successful session check. Drops synced leftovers of other users. */
export async function unlock(userId: number, offlineKey: string, lifetimeMinutes: number): Promise<void> {
  const raw = Uint8Array.from(atob(offlineKey), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  const record: KeyRecord = { id: 'key', key, userId, validUntil: Date.now() + lifetimeMinutes * 60_000 }
  const d = await db()
  const tx = d.transaction(['keys', 'records'], 'readwrite')
  for (const entry of await tx.objectStore('records').getAll()) {
    if (entry.userId !== userId && !entry.unsynced) await tx.objectStore('records').delete(entry.id)
  }
  await tx.objectStore('keys').put(record)
  await tx.done
  active = record
}

/** Reopens the vault without the server. Returns the user id, or null if locked or expired. */
export async function resume(): Promise<number | null> {
  const record = await (await db()).get('keys', 'key')
  if (!record) return null
  if (record.validUntil < Date.now()) {
    await lock()
    return null
  }
  active = record
  return record.userId
}

/** Session expired: only unsynced matches stay, unreadable without a new sign-in. */
export async function lock(): Promise<void> {
  // Input entered a moment ago must reach the disk before the key goes away.
  await Promise.allSettled(saving)
  active = null
  emptied++
  const tx = (await db()).transaction(['keys', 'records'], 'readwrite')
  await tx.objectStore('keys').clear()
  for (const entry of await tx.objectStore('records').getAll()) {
    if (!entry.unsynced) await tx.objectStore('records').delete(entry.id)
  }
  await tx.done
}

/** Sign-out: removes everything that belongs to the current user. */
export async function wipe(): Promise<void> {
  await Promise.allSettled(saving)
  const userId = active?.userId
  active = null
  emptied++
  const tx = (await db()).transaction(['keys', 'records'], 'readwrite')
  await tx.objectStore('keys').clear()
  for (const entry of await tx.objectStore('records').getAll()) {
    if (entry.userId === userId || !entry.unsynced) await tx.objectStore('records').delete(entry.id)
  }
  await tx.done
}

const recordId = (userId: number, name: string) => `${userId}:${name}`

/** The device was offline for longer than the session may last. */
export function expired(): boolean {
  return active !== null && active.validUntil < Date.now()
}

/** Whose vault is open. What was asked for under one account must not be kept under the next. */
export const owner = (): number | null => active?.userId ?? null
/** The same again after signing out and in: what was asked for before must not be kept either. */
export const era = (): string => `${owner()}/${emptied}`
/** Locked is not taken over: the same account may sign in again. */
export const takenOver = (from: number | null): boolean => active !== null && active.userId !== from

export class VaultLockedError extends Error {}

function current(): KeyRecord {
  if (!active) throw new VaultLockedError('vault is locked')
  return active
}

async function open<T>(record: VaultRecord, key: CryptoKey): Promise<T | null> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: record.sealed.iv, additionalData: new TextEncoder().encode(record.id) },
      key,
      record.sealed.data,
    )
    return JSON.parse(new TextDecoder().decode(plain)) as T
  } catch {
    return null
  }
}

export function save(kind: VaultRecord['kind'], name: string, value: unknown, unsynced = false): Promise<void> {
  const task = seal(kind, name, value, unsynced)
  const tracked = task.catch(() => undefined).finally(() => saving.delete(tracked))
  saving.add(tracked)
  return task
}

async function seal(kind: VaultRecord['kind'], name: string, value: unknown, unsynced: boolean): Promise<void> {
  const { key, userId } = current()
  const id = recordId(userId, name)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  )
  // Signed out while encrypting: do not bring the record back.
  if (active?.userId !== userId) throw new VaultLockedError('vault is locked')
  const tx = (await db()).transaction(['keys', 'records'], 'readwrite')
  // Another tab may have signed out or changed the account.
  const allowed = (await tx.objectStore('keys').get('key'))?.userId === userId
  if (allowed) await tx.objectStore('records').put({ id, userId, kind, unsynced, sealed: { iv, data } })
  await tx.done
  if (!allowed) throw new VaultLockedError('vault is locked')
}

export async function load<T>(name: string): Promise<T | null> {
  const { key, userId } = current()
  const record = await (await db()).get('records', recordId(userId, name))
  return record ? open<T>(record, key) : null
}

export async function loadAll<T>(kind: VaultRecord['kind']): Promise<T[]> {
  const { key, userId } = current()
  const records = (await (await db()).getAll('records')).filter((r) => r.userId === userId && r.kind === kind)
  const values = await Promise.all(records.map((r) => open<T>(r, key)))
  return values.filter((v): v is Awaited<T> & T => v !== null)
}

export async function remove(name: string): Promise<void> {
  // Whose it is, is settled now and not once the database is open.
  const id = recordId(current().userId, name)
  await (await db()).delete('records', id)
}

/** For tests: forget the in-memory state as if the app had been closed. */
export function forgetForTest(): void {
  active = null
}

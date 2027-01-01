import type { Locale } from '../api/types'

/**
 * Voices that come with DartStats: one file per voice and language, in which every call is a clip of
 * its own. `index.json` says where each one lies. How they were made: scripts/voices/README.md
 */
export const RECORDED = ['caller', 'ruhig', 'klar'] as const
export type RecordedVoice = (typeof RECORDED)[number]

type Index = Record<string, [offset: number, length: number]>
export interface Pack {
  index: Index
  bytes: ArrayBuffer
}

const files = import.meta.glob<string>('./packs/*.mp3', { query: '?url', import: 'default', eager: true })
const indexes = import.meta.glob<Index>('./packs/*.json', { import: 'default' })

/** Not in the cache of the app: most devices never need them. Once fetched they also work offline. */
const CACHE = 'dartstats-voices'

/** `size` tells the file from half of it, and from a page the server may send in its place. */
async function bytesOf(url: string, size: number): Promise<ArrayBuffer> {
  const cache = await globalThis.caches?.open(CACHE).catch(() => undefined)
  const kept = await cache?.match(url).then((found) => found?.arrayBuffer()).catch(() => undefined)
  if (kept?.byteLength === size) return kept
  const response = await fetch(url)
  const copy = response.clone()
  const bytes = await response.arrayBuffer()
  if (!response.ok || bytes.byteLength !== size) throw new Error(`voice: ${response.status}, ${bytes.byteLength} bytes`)
  try {
    await cache?.put(url, copy)
    // Files of earlier versions have other names.
    const current = new Set(Object.values(files).map((file) => new URL(file, location.href).href))
    for (const request of (await cache?.keys()) ?? []) if (!current.has(request.url)) await cache?.delete(request)
  } catch {
    // No room left. Then it is fetched again next time.
  }
  return bytes
}

export type PackState = 'loading' | 'ready' | 'failed'
const packs = new Map<string, { state: PackState; pack?: Pack; done: Promise<Pack | null> }>()
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())

export function onPacks(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

async function load(key: string): Promise<Pack> {
  const index = await indexes[`${key}.json`]()
  const size = Math.max(...Object.values(index).map(([offset, length]) => offset + length))
  return { index, bytes: await bytesOf(files[`${key}.mp3`], size) }
}

const keyOf = (voice: RecordedVoice, locale: Locale) => `./packs/${voice}-${locale}`
export const packState = (voice: RecordedVoice, locale: Locale): PackState | null => packs.get(keyOf(voice, locale))?.state ?? null

/** Fetches a voice, or tries again after that has failed. */
export function prepare(voice: RecordedVoice, locale: Locale): Promise<Pack | null> {
  const key = keyOf(voice, locale)
  const known = packs.get(key)
  if (known && known.state !== 'failed') return known.done
  const entry: { state: PackState; pack?: Pack; done: Promise<Pack | null> } = {
    state: 'loading',
    done: load(key).then(
      (pack) => {
        entry.pack = pack
        entry.state = 'ready'
        changed()
        return pack
      },
      () => {
        entry.state = 'failed'
        changed()
        return null
      },
    ),
  }
  packs.set(key, entry)
  changed()
  return entry.done
}

export const packOf = (voice: RecordedVoice, locale: Locale): Pack | null => packs.get(keyOf(voice, locale))?.pack ?? null

let context: AudioContext | null = null
let source: AudioBufferSourceNode | null = null

export const hasAudio = (): boolean => typeof AudioContext !== 'undefined'

/** Most browsers let a page make sound only after a touch, and after a phone call it takes another one. */
export function openMouth(): void {
  if (!hasAudio()) return
  context ??= new AudioContext()
  if (context.state !== 'running') void context.resume().catch(() => undefined)
}

export function stopClip(): void {
  source?.stop()
  source = null
}

/** The touch that led to a call has only just asked for sound, and the answer takes a moment. */
async function awake(): Promise<boolean> {
  if (!context) return false
  if (context.state !== 'running') {
    await Promise.race([context.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 400))])
  }
  // Read anew: TypeScript takes it for what it was before the wait.
  return (context.state as AudioContextState) === 'running'
}

/** Plays one clip to its end. False if there is none for it, or if the page may not make sound yet. */
export async function playClip(pack: Pack, text: string, current: () => boolean): Promise<boolean> {
  const place = pack.index[text]
  if (!place || !(await awake())) return false
  const buffer = await context!.decodeAudioData(pack.bytes.slice(place[0], place[0] + place[1]))
  if (!current()) return true
  return new Promise((resolve) => {
    const clip = context!.createBufferSource()
    clip.buffer = buffer
    clip.connect(context!.destination)
    const done = () => {
      clearTimeout(timer)
      clip.disconnect()
      if (source === clip) source = null
      resolve(true)
    }
    // A phone call stops the clock of the sound, and then it never ends. It must not go on afterwards either.
    const timer = setTimeout(done, buffer.duration * 1_000 + 1_000)
    clip.onended = done
    source = clip
    clip.start()
  })
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { suggestCheckouts } from '../engine'
import i18n from '../i18n'
import { formatPlace } from '../ui/modes'

const indexes = import.meta.glob<Record<string, [number, number]>>('./packs/*.json', { import: 'default', eager: true })

/** Everything `callsFor` can ask of a recorded voice. */
function vocabulary(): string[] {
  const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
  const impossible = [163, 166, 169, 172, 173, 175, 176, 178, 179]
  return [
    ...['caller.hello', 'caller.gameShot', 'caller.nothing', 'caller.halved', 'caller.matchPlain', 'match.bust', 'match.matchFinished'].map((key) => i18n.t(key)),
    ...upTo(180).filter((n) => !impossible.includes(n)).map(String),
    ...upTo(180)
      .filter((n) => (['straight', 'double', 'master'] as const).some((out) => suggestCheckouts(n, 3, out, { limit: 1 }).length > 0))
      .map((points) => i18n.t('caller.requiresPlain', { points })),
    ...[...upTo(20), 25].map((n) => i18n.t('caller.minus', { points: 2 * n })),
    ...upTo(9).flatMap((count) => [i18n.t('caller.marks', { count }), i18n.t('caller.lives', { count })]),
    ...upTo(15).map((leg) => i18n.t('caller.legPlain', { leg })),
    ...upTo(8).map((n) => i18n.t('caller.placedPlain', { place: formatPlace(n) })),
  ]
}

describe('the recorded voices', () => {
  afterEach(() => void i18n.changeLanguage('de'))

  it.each(['de', 'en'])('know every call in %s', async (locale) => {
    await i18n.changeLanguage(locale)
    for (const voice of ['caller', 'ruhig', 'klar']) {
      const index = indexes[`./packs/${voice}-${locale}.json`]
      expect(vocabulary().filter((text) => !(text in index))).toEqual([])
    }
  })
})

describe('fetching a voice', () => {
  beforeEach(() => void vi.resetModules())
  afterEach(() => void vi.unstubAllGlobals())

  it('takes nothing but the whole file, and tries again', async () => {
    const index = indexes['./packs/klar-de.json']
    const size = Math.max(...Object.values(index).map(([offset, length]) => offset + length))
    const answers = [new Response('<!doctype html>'), new Response(new Uint8Array(size))]
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(answers.shift()!)))
    const { packState, prepare } = await import('./recorded')
    expect(await prepare('klar', 'de')).toBeNull()
    expect(packState('klar', 'de')).toBe('failed')
    expect((await prepare('klar', 'de'))?.bytes.byteLength).toBe(size)
    expect(packState('klar', 'de')).toBe('ready')
    await prepare('klar', 'de')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('calls with a recorded voice', () => {
  const heard: string[] = []
  beforeEach(() => {
    heard.length = 0
    localStorage.clear()
    vi.resetModules()
    vi.doMock('./recorded', () => ({
      RECORDED: ['caller', 'ruhig', 'klar'],
      hasAudio: () => true,
      onPacks: () => () => {},
      openMouth: () => {},
      packOf: () => ({ index: {}, bytes: new ArrayBuffer(0) }),
      packState: () => 'ready',
      prepare: () => Promise.resolve(null),
      stopClip: () => {},
      playClip: (_: unknown, text: string) => {
        if (text === '27') return Promise.resolve(false)
        heard.push(`clip ${text}`)
        return Promise.resolve(true)
      },
    }))
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Anna', lang: 'de-DE', localService: true, default: true }],
      speak: (u: { text: string; onend?: () => void }) => { heard.push(`device ${u.text}`); u.onend?.() },
      cancel: () => {}, speaking: false, pending: false,
    })
    vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; constructor(text: string) { this.text = text } })
  })
  afterEach(() => {
    vi.doUnmock('./recorded')
    vi.unstubAllGlobals()
  })

  /** With the modules of this test only, so their language has to be set as well. */
  const fresh = async () => {
    await (await import('../i18n')).default.changeLanguage('de')
    return (await import('./useCaller')).announce
  }

  it('leaves only the names and what it does not know to the device', async () => {
    const announce = await fresh()
    await announce([{ text: '60', plain: '60' }, { text: 'Ada braucht 40', plain: 'Noch 40', name: 'Ada', nameFirst: true }])
    await announce([{ text: 'Game Shot. Leg 2 geht an Ben', plain: 'Game Shot. Leg 2', name: 'Ben' }])
    await announce([{ text: '27', plain: '27' }, { text: '640 Punkte', plain: null }])
    expect(heard).toEqual(['clip 60', 'device Ada', 'clip Noch 40', 'clip Game Shot. Leg 2', 'device Ben', 'device 27', 'device 640 Punkte'])
  })

  it('stops as soon as there is something newer to say', async () => {
    const announce = await fresh()
    const old = announce([{ text: '1', plain: '1' }, { text: '2', plain: '2' }, { text: '3', plain: '3' }])
    await announce([{ text: '180', plain: '180' }])
    await old
    expect(heard).toEqual(['clip 1', 'clip 180'])
  })
})

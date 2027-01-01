import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScoreMeta } from '../api/types'
import { ALL_DARTS, MAX_SIDES, nextTarget, replay, suggestCheckouts, type GameConfig } from '../engine'
import i18n from '../i18n'
import { formatPlace } from '../ui/modes'
import { callsFor } from './calls'

const indexes = import.meta.glob<Record<string, [number, number]>>('./packs/*.json', { import: 'default', eager: true })

/** Everything `callsFor` can ask of a recorded voice. */
function vocabulary(): string[] {
  const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
  const impossible = [163, 166, 169, 172, 173, 175, 176, 178, 179]
  return [
    ...['caller.hello', 'caller.gameShot', 'caller.nothing', 'caller.halved', 'caller.killer', 'caller.matchPlain', 'match.bust', 'match.matchFinished'].map((key) => i18n.t(key)),
    ...upTo(180).filter((n) => !impossible.includes(n)).map(String),
    ...upTo(180)
      .filter((n) => (['straight', 'double', 'master'] as const).some((out) => suggestCheckouts(n, 3, out, { limit: 1 }).length > 0))
      .map((points) => i18n.t('caller.requiresPlain', { points })),
    // A double missed in Bob's 27, or at its end whatever was left.
    ...upTo(50).filter((n) => n % 2 === 1 || n <= 40 || n === 50).map((points) => i18n.t('caller.minus', { points })),
    // A Shanghai in the JDC Challenge, with its bonus.
    ...upTo(20).slice(9).map((n) => String(6 * n + 100)),
    ...upTo(9).flatMap((count) => [i18n.t('caller.marks', { count }), i18n.t('caller.lives', { count })]),
    ...upTo(15).map((leg) => i18n.t('caller.legPlain', { leg })),
    ...upTo(MAX_SIDES).map((n) => i18n.t('caller.placedPlain', { place: formatPlace(n) })),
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

/** What is called in a game of darts thrown at random, most of them not far from where they should go. */
function callsOf(config: GameConfig, players: number, random: () => number): string[] {
  const names = Array.from({ length: players }, (_, i) => `p${i}`)
  const meta = { config, sides: names.map((id) => ({ name: null, members: [{ id, playerId: id, name: id, type: 'user', consent: 'accepted' }] })) } as unknown as ScoreMeta
  const sides = names.map((id) => ({ members: [id] }))
  const events: Parameters<typeof replay>[2][number][] = []
  const heard: string[] = []
  let state = replay(config, sides, events)
  for (let i = 0; i < 150 && state.status === 'live'; i++) {
    const darts: string[] = []
    while (darts.length < 3) {
      const near = nextTarget(config, state, darts)?.slice(1)
      const fitting = near && random() < 0.7 ? ALL_DARTS.filter((d) => d.code.slice(1) === near) : ALL_DARTS
      darts.push(fitting[Math.floor(random() * fitting.length)]?.code ?? 'M')
    }
    // A leg may be over before the third dart.
    for (const thrown of [darts, darts.slice(0, 2), darts.slice(0, 1)]) {
      const event = { id: String(i), type: 'visit' as const, payload: { participant: state.thrower!, kind: 'darts' as const, darts: thrown } }
      try {
        const after = replay(config, sides, [...events, event])
        heard.push(...callsFor(meta, state, after).flatMap((call) => call.plain ?? []))
        events.push(event)
        state = after
        break
      } catch {
        // Not a whole visit of this game.
      }
    }
  }
  return heard
}

it('knows whatever a game can lead to', () => {
  let seed = 180
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647
  const format = { type: 'first_to', legs: 1, sets: 1 } as const
  const games: [GameConfig, number][] = [
    [{ mode: 'x01', start: 101, in: 'straight', out: 'straight', format: { ...format, legs: 20 } }, 1],
    [{ mode: 'x01', start: 101, in: 'straight', out: 'straight', format: { ...format, places: true } }, 9],
    [{ mode: 'x01', start: 301, in: 'straight', out: 'master', format }, 2],
    [{ mode: 'cricket', variant: 'standard', format }, 2],
    [{ mode: 'shanghai', rounds: 20, format }, 2],
    [{ mode: 'highscore', rounds: 50, format }, 2],
    [{ mode: 'halveit', format }, 2],
    [{ mode: 'bobs27', format }, 1],
    [{ mode: 'killer', lives: 3, numbers: [20, 19, 18], format }, 3],
    [{ mode: 'jdc', format }, 1],
  ] as [GameConfig, number][]
  const known = new Set(vocabulary())
  const heard = new Set(games.flatMap(([config, players]) => Array.from({ length: 3 }, () => callsOf(config, players, random))).flat())
  expect(heard.size).toBeGreaterThan(150)
  expect([...heard].filter((text) => !known.has(text))).toEqual([])
  for (const text of ['1. Platz', 'Halbiert', 'Bust', 'Game Shot und das Match']) expect(heard).toContain(text)
}, 30_000)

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

  it('drops the taste of a voice once something real is called', async () => {
    let arrived = () => {}
    vi.doMock('./recorded', async (original) => ({
      ...(await original<object>()),
      hasAudio: () => true, openMouth: () => {}, packState: () => 'loading', stopClip: () => {},
      packOf: () => null,
      prepare: () => new Promise((resolve) => { arrived = () => resolve(null) }),
    }))
    const announce = await fresh()
    const { setCaller } = await import('./useCaller')
    setCaller(true)
    await announce([{ text: '60', plain: '60' }])
    arrived()
    await new Promise((resolve) => setTimeout(resolve))
    expect(heard).toEqual(['device 60'])
  })

  it('cuts off a name that takes too long', async () => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    vi.stubGlobal('speechSynthesis', { ...window.speechSynthesis, speak: () => {}, cancel })
    const { speakOut } = await import('./voice')
    const over = speakOut('Ada', 'de')
    await vi.advanceTimersByTimeAsync(5_000)
    await over
    expect(cancel).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('stops as soon as there is something newer to say', async () => {
    const announce = await fresh()
    const old = announce([{ text: '1', plain: '1' }, { text: '2', plain: '2' }, { text: '3', plain: '3' }])
    await announce([{ text: '180', plain: '180' }])
    await old
    expect(heard).toEqual(['clip 1', 'clip 180'])
  })
})

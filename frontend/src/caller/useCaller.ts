import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { Locale, ScoreMeta } from '../api/types'
import type { MatchState } from '../engine'
import i18n from '../i18n'
import { callsFor, type Call } from './calls'
import { hasAudio, onPacks, openMouth, packOf, packState, playClip, prepare, RECORDED, stopClip, type PackState, type RecordedVoice } from './recorded'
import { onVoices, silence, speak, speakOut, unlockOnTouch, voiceFor, voicesKnown } from './voice'

export type CallerVoice = RecordedVoice | 'device'

/** It belongs to the device, not to the account: usually one in the room speaks. */
const listeners = new Set<() => void>()

/** Remembered on the device, or until the page is closed where that is not allowed. Null: never chosen. */
function kept(key: string): { read: () => string | null; write: (next: string) => void } {
  let value: string | null | undefined
  return {
    read: () => {
      if (value !== undefined) return value
      try {
        value = localStorage.getItem(key)
      } catch {
        value = null
      }
      return value
    },
    write: (next) => {
      value = next
      try {
        localStorage.setItem(key, next)
      } catch {
        // See above.
      }
      listeners.forEach((listener) => listener())
    },
  }
}

const caller = kept('dartstats.caller')
const names = kept('dartstats.caller.names')
const voice = kept('dartstats.caller.voice')

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  const stops = [onVoices(listener), onPacks(listener)]
  return () => {
    listeners.delete(listener)
    stops.forEach((stop) => stop())
  }
}

const language = (): Locale => (i18n.language === 'de' ? 'de' : 'en')

/** What was chosen, as far as this device can do it. */
function currentVoice(): CallerVoice {
  const chosen = voice.read()
  // While the browser still collects its voices, nothing is fetched in place of the chosen one.
  if (!hasAudio() || (chosen === 'device' && (voiceFor(language()) || !voicesKnown()))) return 'device'
  return RECORDED.find((v) => v === chosen) ?? RECORDED[0]
}

/** The voice of the device says names as well as anything else. Next to a recorded one it is a second voice, so only on request. */
const withNames = (): boolean => (names.read() === null ? currentVoice() === 'device' : names.read() === '1' && voiceFor(language()) !== null)

let turn = 0
function hush(): void {
  turn++
  silence()
  stopClip()
}

/** Says it now. What is still being said is old news by then. */
export async function announce(calls: Call[]): Promise<void> {
  if (calls.length === 0) return
  const locale = language()
  const by = currentVoice()
  const pack = by === 'device' ? null : packOf(by, locale)
  hush()
  if (!pack) {
    // Still on its way, or there is no connection. Better another voice than none.
    speak(calls.map((call) => call.text), locale)
    return
  }
  const mine = turn
  const current = () => mine === turn
  for (const { text, plain, name, nameFirst } of calls) {
    if (name && nameFirst) await speakOut(name, locale)
    if (!current()) return
    if (plain === null || !(await playClip(pack, plain, current).catch(() => false))) {
      if (current()) await speakOut(plain ?? text, locale)
    }
    if (name && !nameFirst && current()) await speakOut(name, locale)
    if (!current()) return
  }
}

/** Heard at once, so that the volume can be set before it matters. */
async function sample(texts: string[]): Promise<void> {
  const by = currentVoice()
  const locale = language()
  const mine = turn
  openMouth()
  if (by !== 'device') await prepare(by, locale)
  // Switched off, to another voice or language, or overtaken by a real call while it was fetched.
  if (mine === turn && caller.read() === '1' && currentVoice() === by && language() === locale) await announce(texts.map((text) => ({ text, plain: text })))
}

export function setCaller(next: boolean): void {
  caller.write(next ? '1' : '0')
  hush()
  if (next) void sample([i18n.t('caller.hello')])
}

export function setCallerVoice(next: CallerVoice): void {
  hush()
  voice.write(next)
  void sample([i18n.t('caller.hello'), '180'])
}

export const setCallerNames = (next: boolean): void => names.write(next ? '1' : '0')

export interface CallerSetting {
  enabled: boolean
  /** The device can speak at all. */
  available: boolean
  voice: CallerVoice
  /** It has a voice for the language of the app that needs no connection. */
  deviceVoice: boolean
  withNames: boolean
  /** Of the recorded voice that is chosen. */
  pack: PackState | null
}

export function useCallerSetting(): CallerSetting {
  useTranslation()
  const on = useSyncExternalStore(subscribe, caller.read) === '1'
  const deviceVoice = useSyncExternalStore(subscribe, () => voiceFor(language()) !== null)
  const chosen = useSyncExternalStore(subscribe, currentVoice)
  const named = useSyncExternalStore(subscribe, withNames)
  const pack = useSyncExternalStore(subscribe, () => (chosen === 'device' ? null : packState(chosen, language())))
  const available = chosen !== 'device' || deviceVoice
  return { enabled: on && available, available, voice: chosen, deviceVoice, withNames: named, pack }
}

/** Calls the scores of a match, whoever enters them. What was there when it was opened stays unsaid. */
export function useCaller(meta: ScoreMeta | undefined, state: MatchState | null): void {
  const { enabled, voice: by } = useCallerSetting()
  const { i18n: { language: locale } } = useTranslation()
  const before = useRef<{ id: string; state: MatchState } | null>(null)
  const id = meta?.sides[0]?.members[0]?.id

  useEffect(() => {
    if (!enabled) return
    const lock = unlockOnTouch()
    // An installed app may speak without a touch, which matters where nobody touches anything.
    openMouth()
    // Not only the first one: after a call or a locked screen a phone is silent again.
    document.addEventListener('pointerup', openMouth)
    document.addEventListener('keydown', openMouth)
    return () => {
      lock()
      document.removeEventListener('pointerup', openMouth)
      document.removeEventListener('keydown', openMouth)
      hush()
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled || by === 'device') return
    const fetchIt = () => void prepare(by, language())
    fetchIt()
    window.addEventListener('online', fetchIt)
    return () => window.removeEventListener('online', fetchIt)
  }, [enabled, by, locale])

  useEffect(() => {
    const last = before.current
    before.current = id && state ? { id, state } : null
    if (!enabled || !meta || !state || last?.id !== id || !last) return
    // Taken back while it is still being said.
    if (state.visits.length < last.state.visits.length || (last.state.status === 'finished' && state.status !== 'finished')) hush()
    else void announce(callsFor(meta, last.state, state, withNames()))
  }, [enabled, meta, state, id])
}

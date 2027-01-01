import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { Locale, ScoreMeta } from '../api/types'
import type { MatchState } from '../engine'
import i18n from '../i18n'
import { callsFor } from './calls'
import { onVoices, silence, speak, unlockOnTouch, voiceFor } from './voice'

/** It belongs to the device, not to the account: usually one in the room speaks. */
const listeners = new Set<() => void>()

/** Remembered on the device, or until the page is closed where that is not allowed. */
function flag(key: string, initial: boolean): { read: () => boolean; write: (next: boolean) => void } {
  let value: boolean | null = null
  return {
    read: () => {
      try {
        const stored = localStorage.getItem(key)
        value ??= stored === null ? initial : stored === '1'
      } catch {
        value ??= initial
      }
      return value
    },
    write: (next) => {
      value = next
      try {
        if (next === initial) localStorage.removeItem(key)
        else localStorage.setItem(key, next ? '1' : '0')
      } catch {
        // See above.
      }
      listeners.forEach((listener) => listener())
    },
  }
}

const caller = flag('dartstats.caller', false)
const names = flag('dartstats.caller.names', true)

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  const stop = onVoices(listener)
  return () => {
    listeners.delete(listener)
    stop()
  }
}

const language = (): Locale => (i18n.language === 'de' ? 'de' : 'en')

export function setCaller(next: boolean): void {
  // Heard at once, so that the volume can be set before it matters.
  if (next) speak([i18n.t('caller.hello')], language())
  else silence()
  caller.write(next)
}

export const setCallerNames = names.write

/** available: the device has a voice for the language of the app that needs no connection. */
export function useCallerSetting(): { enabled: boolean; available: boolean; withNames: boolean } {
  useTranslation()
  const enabled = useSyncExternalStore(subscribe, caller.read)
  const available = useSyncExternalStore(subscribe, () => voiceFor(language()) !== null)
  const withNames = useSyncExternalStore(subscribe, names.read)
  return { enabled: enabled && available, available, withNames }
}

/** Calls the scores of a match, whoever enters them. What was there when it was opened stays unsaid. */
export function useCaller(meta: ScoreMeta | undefined, state: MatchState | null): void {
  const { enabled } = useCallerSetting()
  const before = useRef<{ id: string; state: MatchState } | null>(null)
  const id = meta?.sides[0]?.members[0]?.id

  useEffect(() => {
    if (!enabled) return
    const lock = unlockOnTouch()
    return () => {
      lock()
      silence()
    }
  }, [enabled])

  useEffect(() => {
    const last = before.current
    before.current = id && state ? { id, state } : null
    if (!enabled || !meta || !state || last?.id !== id || !last) return
    // Taken back while it is still being said.
    if (state.visits.length < last.state.visits.length || (last.state.status === 'finished' && state.status !== 'finished')) silence()
    else speak(callsFor(meta, last.state, state, names.read()), language())
  }, [enabled, meta, state, id])
}

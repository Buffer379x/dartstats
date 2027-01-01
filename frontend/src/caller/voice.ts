import type { Locale } from '../api/types'

/**
 * The voice of the device, for everything the recorded ones do not know, names above all. Only
 * voices that work on the device itself are used: the others send every name and score to the maker
 * of the browser.
 */
const synth = (): SpeechSynthesis | null => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null)

/** Apple lists joke voices among the others, in alphabetical order. */
const GOOD = /^(Anna|Markus|Petra|Viktor|Daniel|Samantha|Kate|Serena|Microsoft (Katja|Hedda|Stefan|Hazel|George|Zira|David))\b/

export function voiceFor(locale: Locale): SpeechSynthesisVoice | null {
  const voices = (synth()?.getVoices() ?? []).filter((v) => v.localService && v.lang.toLowerCase().startsWith(locale))
  return voices.find((v) => GOOD.test(v.name)) ?? voices.find((v) => v.default) ?? voices[0] ?? null
}

/** Some never have any. */
const LONG_ENOUGH = 3_000
const began = Date.now()

/** Many browsers load their voices only after they were asked for them. */
export function onVoices(listener: () => void): () => void {
  const s = synth()
  s?.addEventListener?.('voiceschanged', listener)
  const timer = setTimeout(listener, Math.max(0, began + LONG_ENOUGH - Date.now()))
  return () => {
    clearTimeout(timer)
    s?.removeEventListener?.('voiceschanged', listener)
  }
}

/** What `speakOut` is waiting for. */
let waitedFor: SpeechSynthesisUtterance | null = null

/** Says it now. What is still being said is old news by then. */
export function speak(texts: string[], locale: Locale): void {
  const s = synth()
  const voice = voiceFor(locale)
  if (!s || !voice || texts.length === 0) return
  silence()
  for (const text of texts) {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    s.speak(utterance)
  }
}

/** One text, and when it is over. A voice that takes far too long is cut off, or it would talk into what comes next. */
export function speakOut(text: string, locale: Locale): Promise<void> {
  const s = synth()
  const voice = voiceFor(locale)
  if (!s || !voice) return Promise.resolve()
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    const done = () => {
      clearTimeout(timer)
      if (waitedFor === utterance) waitedFor = null
      resolve()
    }
    const timer = setTimeout(() => {
      if (waitedFor === utterance) s.cancel()
      done()
    }, 1_500 + text.length * 120)
    utterance.onend = done
    utterance.onerror = done
    waitedFor = utterance
    s.speak(utterance)
  })
}

/** Only if there is something to stop: some browsers swallow what is said right after it. */
export function silence(): void {
  const s = synth()
  waitedFor = null
  if (s?.speaking || s?.pending) s.cancel()
}

/** Whether the list of voices is there, whatever it holds, or nobody has to wait for it any more. */
export const voicesKnown = (): boolean => !synth() || synth()!.getVoices().length > 0 || Date.now() - began >= LONG_ENOUGH

/** Until the first touch of a page a phone stays silent. An empty text is enough to open its mouth. */
export function unlockOnTouch(): () => void {
  const unlock = () => {
    const s = synth()
    if (s && !s.speaking && !s.pending) s.speak(new SpeechSynthesisUtterance(''))
  }
  document.addEventListener('pointerup', unlock, { once: true })
  return () => document.removeEventListener('pointerup', unlock)
}

import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DartCode, DartsVisitInput, X01Config } from '../../engine'
import { Dartboard } from '../../ui/Dartboard'
import { dartShort, formatDartLabel } from '../../ui/format'
import { IconKeypad, IconPlay } from '../../ui/icons'
import { useToast } from '../../ui/Toast'
import { ConfirmVisit, type Confirm } from './ConfirmVisit'
import { DartSlots, type Redo } from './DartSlots'
import { useVisitDarts } from './useVisitDarts'
import { BIG_TREBLES, dartFromKeys, previewX01Darts, shortcutKeys } from './visitLogic'

const SEGMENTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const
const NO_ROUTE: DartCode[] = []

/** Whether the board is shown, and then how large the key was that led to it. Unknown after turning the device. */
export type OnBoard = false | { width?: number; height?: number }

interface DetailedInputProps {
  participant: string
  before: number
  opened: boolean
  config: X01Config
  /** Points so far in a mode that counts up. Then there is no rest. */
  collected?: number
  /** With it a complete visit waits for a last look. */
  confirm?: Confirm
  canUndo: boolean
  redo?: Redo
  disabled?: boolean
  /** The dartboard instead of the keys. It stays for the whole match. */
  onBoard: OnBoard
  onSwitch: (onBoard: OnBoard) => void
  /** Suggested way out for the darts in hand. */
  route?: DartCode[]
  onCommit: (visit: DartsVisitInput) => void
  onUndo: () => void
  onPreviewChange?: (points: number | null, dartsLeft: number, opened: boolean) => void
  onBusyChange?: (busy: boolean) => void
}

export function DetailedInput({
  participant,
  before,
  opened,
  config,
  collected,
  confirm,
  canUndo,
  redo,
  disabled = false,
  onBoard,
  onSwitch,
  route = NO_ROUTE,
  onCommit,
  onUndo,
  onPreviewChange,
  onBusyChange,
}: DetailedInputProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const { darts, at, before: thrown, including, put, choose, takeOut } = useVisitDarts()
  const [mod, setMod] = useState<'S' | 'D' | 'T'>('S')
  const [typed, setTyped] = useState('')
  const [places, setPlaces] = useState(BIG_TREBLES)
  const shortcuts = shortcutKeys(route, places)
  // Every dart brings a new route. What stays on it must not move under the finger.
  if (shortcuts.join() !== places.join()) setPlaces(shortcuts)

  const preview = useMemo(
    () => previewX01Darts(before, opened, darts, config),
    [before, opened, darts, config],
  )
  const complete = preview.complete && at === null
  // What is left is counted up to the dart that is being replaced, so that the way out begins with that one.
  const upTo = thrown.length
  const shown = useMemo(
    () => previewX01Darts(before, opened, darts.slice(0, upTo), config),
    [before, opened, darts, upTo, config],
  )

  useEffect(() => {
    onPreviewChange?.(upTo > 0 ? shown.points : null, complete ? 0 : 3 - upTo, shown.opened)
  }, [upTo, shown.points, shown.opened, complete, onPreviewChange])

  useEffect(() => {
    onBusyChange?.(darts.length > 0 || typed !== '')
  }, [darts.length, typed, onBusyChange])

  const addDart = (code: DartCode) => {
    if (disabled || complete) return
    setTyped('')
    setMod('S')
    const over = (all: DartCode[]) => previewX01Darts(before, opened, all, config).complete
    const next = including(code, over)
    if (over(next) && !confirm) {
      onCommit({ participant, kind: 'darts', darts: next })
      put([])
    } else {
      put(next)
    }
  }

  const visit: DartsVisitInput = { participant, kind: 'darts', darts }

  // Keyboard: T or D for the ring, the number, Enter. 0 is a miss, 25 the outer bull, 50 the bull.
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (disabled || e.metaKey || e.ctrlKey || e.altKey) return
    const target = e.target as HTMLElement | null
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
    if (document.querySelector('[role="dialog"]')) return
    const key = e.key.toUpperCase()
    if (key === 'BACKSPACE') {
      if (typed !== '') setTyped(typed.slice(0, -1))
      else if (darts.length > 0) takeOut()
    } else if (key === 'S' || key === 'D' || key === 'T') {
      setMod(key === mod ? 'S' : key)
    } else if (/^\d$/.test(key) && !complete) {
      setTyped((prev) => (prev + key).slice(0, 3))
    } else if (key === 'ENTER' && typed !== '') {
      const code = dartFromKeys(mod, Number(typed))
      if (code) addDart(code)
      else toast.show(t('errors.invalid_dart'), 'danger')
      setMod('S')
      setTyped('')
    } else {
      return
    }
    e.preventDefault()
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKeyDown(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  return (
    <div className="score-input keys-detailed">
      <DartSlots darts={darts} at={at} typed={typed && `${mod === 'S' ? '' : mod}${typed}`} disabled={disabled} canUndo={canUndo} redo={redo} onChoose={choose} onTakeOut={takeOut} onClearTyped={() => setTyped('')} onUndo={onUndo} />

      {!onBoard ? (
        <>
          <div className="keys keys-shortcuts">
            {shortcuts.map((code, i) => (
              <button
                key={i}
                type="button"
                className={`key key-flat ${route.includes(code) ? 'key-route' : ''}`}
                aria-label={t('match.enterDart', { dart: formatDartLabel(code) })}
                disabled={disabled}
                onClick={() => addDart(code)}
              >
                {dartShort(code)}
              </button>
            ))}
          </div>

          <div className="keys keys-ring">
            {(['S', 'D', 'T'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className="key key-word key-flat"
                aria-pressed={mod === m}
                disabled={disabled}
                onClick={() => setMod(m)}
              >
                {m === 'S' ? t('match.single') : m === 'D' ? t('match.double') : t('match.triple')}
              </button>
            ))}
          </div>

          <div className={`keys keys-segments ${mod === 'S' ? '' : 'keys-marked'}`}>
            {SEGMENTS.map((seg) => (
              <button key={seg} type="button" className="key" disabled={disabled} onClick={() => addDart(`${mod}${seg}`)}>
                {mod === 'S' ? seg : `${mod}${seg}`}
              </button>
            ))}
          </div>
          <div className="keys keys-rest">
            <button type="button" className="key" disabled={disabled} onClick={() => addDart('SB')}>
              {t('match.outerBull')}
            </button>
            <button type="button" className="key key-word key-dbull" disabled={disabled} onClick={() => addDart('DB')}>
              {t('match.bull')}
            </button>
            <button type="button" className="key key-word key-miss" disabled={disabled} onClick={() => addDart('M')}>
              {t('match.miss')}
            </button>
            <BoardKey onSwitch={onSwitch} />
          </div>
        </>
      ) : (
        <BoardInput back={onBoard} disabled={disabled} onSelect={addDart} onClose={() => onSwitch(false)} />
      )}

      {confirm && complete ? (
        <ConfirmVisit
          points={preview.scored}
          remark={
            preview.bust ? { tone: 'danger', text: t('match.bust') }
              : preview.finish ? { tone: 'green', text: t('match.checkoutLabel') }
                : collected !== undefined ? { tone: 'neutral', text: t('match.cricketPoints'), rest: collected + preview.scored }
                  : { tone: 'neutral', text: t('match.rest'), rest: preview.points }
          }
          ending={confirm(visit)}
          onConfirm={() => onCommit(visit)}
        />
      ) : null}
    </div>
  )
}

/**
 * Changes from the keys to the board. Always the last key at the bottom, where the key that leads back
 * is as well, in the same size: touching the same place twice changes nothing, and the key that takes back
 * is far away.
 */
export function BoardKey({ onSwitch }: { onSwitch: (onBoard: OnBoard) => void }) {
  const { t } = useTranslation()
  return (
    <button type="button" className="key key-icon key-flat key-switch" aria-label={t('match.boardView')} onClick={(e) => onSwitch({ width: e.currentTarget.offsetWidth, height: e.currentTarget.offsetHeight })}>
      <IconPlay size={22} />
    </button>
  )
}

/** The dartboard instead of the keys, with everything that is not on it. */
export function BoardInput({
  back,
  disabled = false,
  highlight,
  onSelect,
  onClose,
}: {
  /** The size of the key that leads back. */
  back: { width?: number; height?: number }
  disabled?: boolean
  highlight?: readonly number[]
  onSelect: (code: DartCode) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="input-board">
      <Dartboard maxWidth="none" onSelect={onSelect} highlightSegments={highlight} disabled={disabled} />
      <div className="keys keys-board">
        <button type="button" className="key key-word" disabled={disabled} onClick={() => onSelect('M')}>
          {t('match.miss')}
        </button>
        <button type="button" className="key key-icon key-flat key-switch" style={back} aria-label={t('match.keysView')} onClick={onClose}>
          <IconKeypad size={22} />
        </button>
      </div>
    </div>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DartCode, DartsVisitInput, X01Config } from '../../engine'
import { Dartboard } from '../../ui/Dartboard'
import { dartShort, formatDartLabel } from '../../ui/format'
import { IconKeypad, IconPlay } from '../../ui/icons'
import { DartSlots } from './DartSlots'
import { previewX01Darts } from './visitLogic'

const SEGMENTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const
const BIG_TREBLES: DartCode[] = ['T20', 'T19', 'T18']
const NO_ROUTE: DartCode[] = []

interface DetailedInputProps {
  participant: string
  before: number
  opened: boolean
  config: X01Config
  canUndo: boolean
  disabled?: boolean
  /** Suggested way out for the darts in hand. */
  route?: DartCode[]
  onCommit: (visit: DartsVisitInput) => void
  onUndo: () => void
  onPreviewChange?: (points: number | null, dartsLeft: number) => void
  onBusyChange?: (busy: boolean) => void
}

export function DetailedInput({
  participant,
  before,
  opened,
  config,
  canUndo,
  disabled = false,
  route = NO_ROUTE,
  onCommit,
  onUndo,
  onPreviewChange,
  onBusyChange,
}: DetailedInputProps) {
  const { t } = useTranslation()
  const [darts, setDarts] = useState<DartCode[]>([])
  const [mod, setMod] = useState<'S' | 'D' | 'T'>('S')
  const [typed, setTyped] = useState('')
  const [view, setView] = useState<'keys' | 'board'>('keys')

  const preview = useMemo(
    () => previewX01Darts(before, opened, darts, config),
    [before, opened, darts, config],
  )

  useEffect(() => {
    onPreviewChange?.(darts.length > 0 ? preview.points : null, Math.max(1, 3 - darts.length))
  }, [darts.length, preview.points, onPreviewChange])

  useEffect(() => {
    onBusyChange?.(darts.length > 0)
  }, [darts.length, onBusyChange])

  const addDart = useCallback(
    (code: DartCode) => {
      if (disabled || darts.length >= 3) return
      const next = [...darts, code]
      const sim = previewX01Darts(before, opened, next, config)
      if (sim.complete) {
        onCommit({ participant, kind: 'darts', darts: next })
        setDarts([])
        setMod('S')
      } else {
        setDarts(next)
        setMod('S')
      }
    },
    [disabled, darts, before, opened, config, onCommit, participant],
  )

  const removeAt = (index: number) => {
    setDarts((prev) => prev.filter((_, i) => i !== index))
  }

  // Keyboard: T or D for the ring, the number, Enter. 0 is a miss, 25 the outer bull, 50 the bull.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabled || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (document.querySelector('[role="dialog"]')) return
      const key = e.key.toUpperCase()
      if (key === 'BACKSPACE') {
        if (typed !== '') setTyped(typed.slice(0, -1))
        else setDarts((prev) => prev.slice(0, -1))
      } else if (key === 'S' || key === 'D' || key === 'T') {
        setMod(key === mod ? 'S' : key)
      } else if (/^\d$/.test(key)) {
        setTyped((prev) => (prev + key).slice(-2))
      } else if (key === 'ENTER' && typed !== '') {
        const n = Number(typed)
        const code: DartCode | null =
          n === 0 ? 'M' : n === 50 ? 'DB' : n === 25 ? (mod === 'D' ? 'DB' : 'SB') : n <= 20 ? `${mod}${n}` : null
        if (code) addDart(code)
        setTyped('')
      } else {
        return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, typed, mod, addDart])

  // Where the darts go most of the time, without choosing the ring first: the way out, else the big trebles.
  const shortcuts = route.length > 0 ? [...new Set(route)] : BIG_TREBLES

  return (
    <div className="score-input">
      <DartSlots darts={darts} typed={typed && `${mod === 'S' ? '' : mod}${typed}`} disabled={disabled} canUndo={canUndo} onRemove={removeAt} onUndo={onUndo} />

      {view === 'keys' ? (
        <>
          <div className="keys keys-shortcuts">
            {shortcuts.map((code) => (
              <button
                key={code}
                type="button"
                className={`key key-flat ${route.length > 0 ? 'key-route' : ''}`}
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
            <button type="button" className="key key-icon key-flat" aria-label={t('match.boardView')} onClick={() => setView('board')}>
              <IconPlay size={22} />
            </button>
          </div>

          <div className={`keys keys-segments ${mod === 'S' ? '' : 'keys-marked'}`}>
            {SEGMENTS.map((seg) => (
              <button key={seg} type="button" className="key" disabled={disabled} onClick={() => addDart(`${mod}${seg}`)}>
                {mod === 'S' ? seg : `${mod}${seg}`}
              </button>
            ))}
          </div>
          <div className="keys keys-three">
            <button type="button" className="key" disabled={disabled} onClick={() => addDart('SB')}>
              {t('match.outerBull')}
            </button>
            <button type="button" className="key key-word" disabled={disabled} onClick={() => addDart('DB')}>
              {t('match.bull')}
            </button>
            <button type="button" className="key key-word" disabled={disabled} onClick={() => addDart('M')}>
              {t('match.miss')}
            </button>
          </div>
        </>
      ) : (
        <BoardInput disabled={disabled} onSelect={addDart} onClose={() => setView('keys')} />
      )}
    </div>
  )
}

/** The dartboard instead of the keys, with everything that is not on it. */
export function BoardInput({
  disabled = false,
  highlight,
  onSelect,
  onClose,
}: {
  disabled?: boolean
  highlight?: readonly number[]
  onSelect: (code: DartCode) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="input-board">
      <Dartboard onSelect={onSelect} highlightSegments={highlight} disabled={disabled} />
      <div className="keys keys-board">
        <button type="button" className="key key-word" disabled={disabled} onClick={() => onSelect('M')}>
          {t('match.miss')}
        </button>
        <button type="button" className="key key-icon key-flat" aria-label={t('match.keysView')} onClick={onClose}>
          <IconKeypad size={22} />
        </button>
      </div>
    </div>
  )
}

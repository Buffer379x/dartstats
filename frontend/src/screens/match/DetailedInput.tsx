import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DartCode, DartsVisitInput, X01Config } from '../../engine'
import { Dartboard } from '../../ui/Dartboard'
import { formatDartLabel } from '../../ui/format'
import { IconUndo } from '../../ui/icons'
import { Button, SegmentedControl } from '../../ui/primitives'
import { previewX01Darts } from './visitLogic'

const SEGMENTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const

interface DetailedInputProps {
  participant: string
  before: number
  opened: boolean
  config: X01Config
  canUndo: boolean
  disabled?: boolean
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
  onCommit,
  onUndo,
  onPreviewChange,
  onBusyChange,
}: DetailedInputProps) {
  const { t } = useTranslation()
  const [darts, setDarts] = useState<DartCode[]>([])
  const [mod, setMod] = useState<'S' | 'D' | 'T'>('S')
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

  // Backspace removes the last entered dart in detailed mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabled || darts.length === 0) return
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (document.querySelector('[role="dialog"]')) return
      if (e.key === 'Backspace') {
        e.preventDefault()
        setDarts((prev) => prev.slice(0, -1))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, darts.length])

  return (
    <div className="keypad-wrap">
      {/* Current visit dart slots + Undo */}
      <div className="dart-slots">
        {[0, 1, 2].map((idx) => {
          const code = darts[idx]
          return (
            <button
              key={idx}
              type="button"
              className={`dart-slot ${code ? 'filled' : ''}`}
              disabled={!code || disabled}
              aria-label={code ? `${t('match.removeDart')} ${formatDartLabel(code)}` : t('match.dartSlot', { index: idx + 1 })}
              onClick={() => removeAt(idx)}
            >
              {code ? formatDartLabel(code) : `–`}
            </button>
          )
        })}
        <Button
          variant="secondary"
          size="sm"
          iconOnly
          aria-label={t('match.undo')}
          disabled={disabled || !canUndo}
          onClick={onUndo}
        >
          <IconUndo size={18} />
        </Button>
      </div>

      {/* Mode switcher: keys vs interactive SVG dartboard */}
      <div className="row-between" style={{ gap: 6 }}>
        {view === 'keys' ? (
          <div className="mod-row" style={{ flex: 1 }}>
            {(['S', 'D', 'T'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className="mod-btn"
                aria-pressed={mod === m}
                disabled={disabled}
                onClick={() => setMod(m)}
              >
                {m === 'S' ? t('match.single') : m === 'D' ? t('match.double') : t('match.triple')}
              </button>
            ))}
          </div>
        ) : (
          <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
            {t('match.restPreview', { value: preview.points })}
          </span>
        )}

        <SegmentedControl
          ariaLabel={t('match.detailedMode')}
          value={view}
          onChange={setView}
          options={[
            { value: 'keys', label: t('match.keysView') },
            { value: 'board', label: t('match.boardView') },
          ]}
        />
      </div>

      {view === 'board' ? (
        <Dartboard onSelect={addDart} disabled={disabled} maxWidth={280} />
      ) : (
        <>
          <div className="detailed-grid">
            {SEGMENTS.map((seg) => (
              <button
                key={seg}
                type="button"
                className="seg-key"
                disabled={disabled}
                onClick={() => addDart(`${mod}${seg}`)}
              >
                {mod === 'S' ? seg : `${mod}${seg}`}
              </button>
            ))}
          </div>
          <div className="grid-2" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 5 }}>
            <button
              type="button"
              className="seg-key seg-key-accent"
              disabled={disabled}
              onClick={() => addDart('SB')}
            >
              {t('match.outerBull')}
            </button>
            <button
              type="button"
              className="seg-key seg-key-accent"
              disabled={disabled}
              onClick={() => addDart('DB')}
            >
              {t('match.bull')}
            </button>
            <button
              type="button"
              className="seg-key seg-key-accent"
              disabled={disabled}
              onClick={() => addDart('M')}
            >
              {t('match.miss')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

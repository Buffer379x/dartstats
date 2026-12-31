import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { parseDart, type DartCode, type MatchState } from '../../engine'
import { dartShort, formatDartLabel } from '../../ui/format'
import { IconPlay } from '../../ui/icons'
import { sideDisplayName } from '../../ui/matchHelpers'
import type { DartInputProps } from './CricketView'
import { DartSlots } from './DartSlots'
import { BoardInput } from './DetailedInput'
import { isComplete, targetKeys } from './visitLogic'

/** Every dart has a target: a key for each field that counts, and one for a miss. */
export function TargetInput({
  meta,
  events,
  state,
  participant,
  canUndo,
  disabled = false,
  onCommit,
  onUndo,
  onPreviewChange,
  onBusyChange,
}: DartInputProps & { state: MatchState }) {
  const { t } = useTranslation()
  const [darts, setDarts] = useState<DartCode[]>([])
  const [view, setView] = useState<'keys' | 'board'>('keys')

  useEffect(() => {
    onBusyChange?.(darts.length > 0)
  }, [darts.length, onBusyChange])

  useEffect(() => {
    onPreviewChange?.(darts)
  }, [darts, onPreviewChange])

  const killer = meta.config.mode === 'killer'
  const keys = useMemo(() => targetKeys(meta.config, state, darts), [meta.config, state, darts])

  const addDart = useCallback(
    (code: DartCode) => {
      if (disabled || darts.length >= 3) return
      const next = [...darts, code]
      if (isComplete(meta, events, participant, next)) {
        onCommit({ participant, kind: 'darts', darts: next })
        setDarts([])
      } else {
        setDarts(next)
      }
    },
    [disabled, darts, meta, events, onCommit, participant],
  )

  // Keyboard: S, D and T for a hit in that ring, 0 for a miss.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabled || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (document.querySelector('[role="dialog"]')) return
      const key = e.key.toUpperCase()
      if (key === 'BACKSPACE') setDarts((prev) => prev.slice(0, -1))
      else if (key === '0') addDart('M')
      else if (/^[SDT]$/.test(key) && !killer && keys.length <= 3) {
        const hit = keys.find(({ code }) => code.startsWith(key))
        if (!hit) return
        addDart(hit.code)
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, keys, killer, addDart])

  const shape = killer ? 'keys-killer' : keys.length > 3 ? 'keys-segments' : 'keys-target'

  return (
    <div className="score-input">
      <DartSlots
        darts={darts}
        disabled={disabled}
        canUndo={canUndo}
        onRemove={(index) => setDarts((prev) => prev.filter((_, i) => i !== index))}
        onUndo={onUndo}
      />

      {view === 'board' ? (
        <BoardInput
          highlight={[...new Set(keys.map(({ code }) => parseDart(code).segment))]}
          disabled={disabled}
          onSelect={addDart}
          onClose={() => setView('keys')}
        />
      ) : (
        <>
          <div className={`keys ${shape}`}>
            {keys.map(({ code, side }) => {
              const name = side === undefined ? undefined : sideDisplayName(meta.sides[side])
              return (
                <button
                  key={code}
                  type="button"
                  className={`key ${/^[DT]/.test(code) ? 'key-ring' : ''}`}
                  aria-label={name ? `${formatDartLabel(code)}, ${name}` : undefined}
                  disabled={disabled}
                  onClick={() => addDart(code)}
                >
                  {code === 'SB' ? t('match.outerBull') : dartShort(code)}
                  {name ? <span className="key-name truncate">{name}</span> : null}
                </button>
              )
            })}
          </div>
          <div className="keys keys-target-rest">
            <button type="button" className="key key-word" disabled={disabled} onClick={() => addDart('M')}>
              {t('modes.missed')}
            </button>
            <button type="button" className="key key-icon key-flat" aria-label={t('match.boardView')} onClick={() => setView('board')}>
              <IconPlay size={22} />
            </button>
          </div>
        </>
      )}
    </div>
  )
}

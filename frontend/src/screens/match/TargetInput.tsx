import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { parseDart, type DartCode, type DartsVisitInput, type MatchState } from '../../engine'
import { dartShort, formatDartLabel } from '../../ui/format'
import { sideDisplayName } from '../../ui/matchHelpers'
import type { DartInputProps } from './CricketView'
import { ConfirmVisit } from './ConfirmVisit'
import { DartSlots } from './DartSlots'
import { BoardInput, BoardKey } from './DetailedInput'
import { isComplete, targetKeys } from './visitLogic'

/** Every dart has a target: a key for each field that counts, and one for a miss. */
export function TargetInput({
  meta,
  events,
  state,
  participant,
  confirm,
  canUndo,
  redo,
  disabled = false,
  onBoard,
  onSwitch,
  onCommit,
  onUndo,
  onPreviewChange,
  onBusyChange,
}: DartInputProps & { state: MatchState }) {
  const { t } = useTranslation()
  const [darts, setDarts] = useState<DartCode[]>([])

  useEffect(() => {
    onBusyChange?.(darts.length > 0)
  }, [darts.length, onBusyChange])

  useEffect(() => {
    onPreviewChange?.(darts)
  }, [darts, onPreviewChange])

  const killer = meta.config.mode === 'killer'
  const keys = useMemo(() => targetKeys(meta.config, state, darts), [meta.config, state, darts])

  const visit: DartsVisitInput = { participant, kind: 'darts', darts }
  const complete = useMemo(() => confirm !== undefined && darts.length > 0 && isComplete(meta, events, participant, darts), [confirm, darts, meta, events, participant])

  const addDart = useCallback(
    (code: DartCode) => {
      if (disabled || complete) return
      const next = [...darts, code]
      if (!confirm && isComplete(meta, events, participant, next)) {
        onCommit({ participant, kind: 'darts', darts: next })
        setDarts([])
      } else {
        setDarts(next)
      }
    },
    [disabled, darts, complete, confirm, meta, events, onCommit, participant],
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
        redo={redo}
        onRemove={(index) => setDarts((prev) => prev.filter((_, i) => i !== index))}
        onUndo={onUndo}
      />

      {onBoard ? (
        <BoardInput
          back={onBoard}
          highlight={[...new Set(keys.map(({ code }) => parseDart(code).segment))]}
          disabled={disabled}
          onSelect={addDart}
          onClose={() => onSwitch(false)}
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
            <BoardKey onSwitch={onSwitch} />
          </div>
        </>
      )}

      {confirm && complete ? <ConfirmVisit ending={confirm(visit)} onConfirm={() => onCommit(visit)} /> : null}
    </div>
  )
}

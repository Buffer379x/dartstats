import { useTranslation } from 'react-i18next'
import type { DartCode } from '../../engine'
import { dartShort, formatDartLabel } from '../../ui/format'
import { IconRedo, IconUndo } from '../../ui/icons'

/** The visit that has just been taken back, as long as nothing else has been entered. */
export interface Redo {
  /** What was thrown, in short. */
  visit: string
  onRedo: () => void
}

/** Lies where the next darts go and leaves with the first of them, so a visit taken back by mistake is one touch away. */
export function RedoKey({ redo, disabled }: { redo: Redo; disabled: boolean }) {
  const { t } = useTranslation()
  return (
    <button type="button" className="key key-word key-redo" disabled={disabled} onClick={redo.onRedo}>
      <IconRedo size={20} />
      <span className="truncate">{t('match.redo', { visit: redo.visit })}</span>
    </button>
  )
}

/** The three darts of the visit. Touching one chooses it, and what is entered next takes its place. */
export function DartSlots({
  darts,
  at = null,
  typed = '',
  disabled = false,
  fixed = false,
  canUndo,
  redo,
  onChoose,
  onTakeOut,
  onClearTyped,
  onUndo,
}: {
  darts: DartCode[]
  /** The one that is being replaced. */
  at?: number | null
  /** Being typed on a keyboard, not a dart yet. */
  typed?: string
  disabled?: boolean
  /** Thrown by a bot: nothing can be taken out, but the previous visit can be taken back. */
  fixed?: boolean
  canUndo?: boolean
  redo?: Redo
  onChoose?: (index: number) => void
  /** The one that is chosen, or the last. */
  onTakeOut?: () => void
  onClearTyped?: () => void
  /** Takes back the previous visit. The same key first drops what is being typed, then the darts in hand, the last one first. */
  onUndo?: () => void
}) {
  const { t } = useTranslation()
  const takeBack = () => {
    if (typed) onClearTyped?.()
    else if (darts.length > 0 && !fixed) onTakeOut?.()
    else onUndo?.()
  }
  const next = at ?? darts.length
  return (
    <div className={`slots ${onUndo ? '' : 'slots-plain'}`}>
      {redo && darts.length === 0 && !typed ? <RedoKey redo={redo} disabled={disabled} /> : [0, 1, 2].map((idx) => {
        const code = darts[idx]
        return (
          <button
            key={idx}
            type="button"
            className={`slot fig ${code ? 'slot-filled' : ''} ${idx === next ? 'slot-next' : ''}`}
            disabled={!code || disabled || fixed}
            aria-label={code ? (fixed ? formatDartLabel(code) : t('match.changeDart', { index: idx + 1, dart: formatDartLabel(code) })) : t('match.dartSlot', { index: idx + 1 })}
            aria-pressed={code && !fixed ? idx === at : undefined}
            onClick={() => onChoose?.(idx)}
          >
            {idx === next && typed ? typed : code ? dartShort(code) : null}
          </button>
        )
      })}
      {onUndo ? (
        <button type="button" className="key key-icon" aria-label={t(at === null ? 'match.undo' : 'match.removeDart')} disabled={disabled || !(canUndo || typed || (darts.length > 0 && !fixed))} onClick={takeBack}>
          <IconUndo size={22} />
        </button>
      ) : null}
    </div>
  )
}

import { useTranslation } from 'react-i18next'
import type { DartCode } from '../../engine'
import { dartShort, formatDartLabel } from '../../ui/format'
import { IconUndo } from '../../ui/icons'

/** The three darts of the visit. Touching one takes it out again. */
export function DartSlots({
  darts,
  typed = '',
  disabled = false,
  canUndo,
  onRemove,
  onUndo,
}: {
  darts: DartCode[]
  /** Being typed on a keyboard, not a dart yet. */
  typed?: string
  disabled?: boolean
  canUndo?: boolean
  onRemove: (index: number) => void
  /** Takes back the previous visit. While darts are in hand the same key takes back the last of them. */
  onUndo?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className={`slots ${onUndo ? '' : 'slots-plain'}`}>
      {[0, 1, 2].map((idx) => {
        const code = darts[idx]
        return (
          <button
            key={idx}
            type="button"
            className={`slot fig ${code ? 'slot-filled' : ''} ${idx === darts.length ? 'slot-next' : ''}`}
            disabled={!code || disabled}
            aria-label={code ? `${t('match.removeDart')} ${formatDartLabel(code)}` : t('match.dartSlot', { index: idx + 1 })}
            onClick={() => onRemove(idx)}
          >
            {code ? dartShort(code) : idx === darts.length ? typed : null}
          </button>
        )
      })}
      {onUndo ? (
        <button type="button" className="key key-icon" aria-label={t('match.undo')} disabled={disabled || !(canUndo || darts.length > 0)} onClick={() => (darts.length > 0 ? onRemove(darts.length - 1) : onUndo())}>
          <IconUndo size={22} />
        </button>
      ) : null}
    </div>
  )
}

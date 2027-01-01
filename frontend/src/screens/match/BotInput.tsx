import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GhostVisit } from '../../api/types'
import type { DartCode } from '../../engine'
import { Dartboard } from '../../ui/Dartboard'
import type { BoardPoint } from '../../ui/board'
import { formatDartLabel } from '../../ui/format'
import { IconUndo } from '../../ui/icons'
import { DartSlots } from './DartSlots'

/** Fast enough not to wait for it, slow enough to follow each dart. */
const PER_DART = 700

export interface BotVisit {
  visit: GhostVisit
  /** Where the darts of a bot stick. Of the ghost only the fields are known. */
  at?: BoardPoint[]
  /** Said about the visit: which leg the ghost takes it from. */
  note?: string
}

/** The bot or the ghost throws, dart by dart. Nothing to enter, but it can be hurried or the own visit taken back. */
export function BotInput({
  name,
  visit: { visit, at, note },
  paused,
  canUndo,
  onShow,
  onCommit,
  onUndo,
}: {
  name: string
  visit: BotVisit
  /** Something else is open. The visit waits for that. */
  paused: boolean
  canUndo: boolean
  onShow: (darts: DartCode[]) => void
  onCommit: (visit: GhostVisit) => void
  onUndo: () => void
}) {
  const { t } = useTranslation()
  const [count, setCount] = useState(0)
  // Entered as a sum, the single darts are unknown. Then the sum appears all at once.
  const darts = visit.kind === 'darts' ? visit.darts : null
  const sum = visit.kind === 'darts' ? '' : visit.bust ? t('match.bust') : String(visit.total)
  const thrown = darts?.slice(0, count) ?? []
  const all = count >= (darts?.length ?? 1)

  const show = useEffectEvent(() => darts && onShow(thrown))
  const commit = useEffectEvent(() => onCommit(visit))

  useEffect(() => {
    if (count > 0) show()
  }, [count])

  useEffect(() => {
    if (paused) return
    const timer = setTimeout(() => (all ? commit() : setCount((n) => n + 1)), PER_DART)
    return () => clearTimeout(timer)
  }, [count, all, paused])

  return (
    <div className="bot score-input">
      {darts ? (
        <DartSlots fixed darts={thrown} canUndo={canUndo} onUndo={onUndo} />
      ) : (
        <div className="entry">
          <span className={`entry-value fig ${all ? '' : 'entry-empty'}`}>{all ? sum : 0}</span>
          <span />
          <button type="button" className="key key-icon" aria-label={t('match.undo')} disabled={!canUndo} onClick={onUndo}>
            <IconUndo size={22} />
          </button>
        </div>
      )}
      <div className="bot-board">
        <Dartboard darts={at?.slice(0, count)} lit={at ? undefined : thrown} />
        <div className="bot-side">
          {note ? <p className="small muted">{note}</p> : null}
          <button type="button" className="key key-word" onClick={() => onCommit(visit)}>
            {t('bot.skip')}
          </button>
        </div>
      </div>
      <span className="sr-only" role="status">
        {all ? `${name}: ${darts ? darts.map(formatDartLabel).join(', ') : sum}` : ''}
      </span>
    </div>
  )
}

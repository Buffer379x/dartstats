import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DartCode } from '../../engine'
import type { BotDart } from '../../match/botThrow'
import { Dartboard } from '../../ui/Dartboard'
import { formatDartLabel } from '../../ui/format'
import { DartSlots } from './DartSlots'

/** Fast enough not to wait for it, slow enough to follow each dart. */
const PER_DART = 700

/** The bot throws, dart by dart. Nothing to enter, but it can be hurried or the own visit taken back. */
export function BotInput({
  name,
  visit,
  paused,
  canUndo,
  onShow,
  onCommit,
  onUndo,
}: {
  name: string
  visit: BotDart[]
  /** Something else is open. The visit waits for that. */
  paused: boolean
  canUndo: boolean
  onShow: (darts: DartCode[]) => void
  onCommit: (darts: DartCode[]) => void
  onUndo: () => void
}) {
  const { t } = useTranslation()
  const [count, setCount] = useState(0)
  const thrown = visit.slice(0, count)
  const all = count >= visit.length

  const show = useEffectEvent(() => onShow(thrown.map((d) => d.code)))
  const commit = useEffectEvent(() => onCommit(visit.map((d) => d.code)))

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
      <DartSlots fixed darts={thrown.map((d) => d.code)} canUndo={canUndo} onUndo={onUndo} />
      <div className="bot-board">
        <Dartboard darts={thrown.map((d) => d.at)} />
        <button type="button" className="key key-word" onClick={() => onCommit(visit.map((d) => d.code))}>
          {t('bot.skip')}
        </button>
      </div>
      <span className="sr-only" role="status">
        {all ? `${name}: ${visit.map((d) => formatDartLabel(d.code)).join(', ')}` : ''}
      </span>
    </div>
  )
}

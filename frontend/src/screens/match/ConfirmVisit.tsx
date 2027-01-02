import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { VisitInput } from '../../engine'
import { Button } from '../../ui/primitives'

/** What is over with a visit. Nothing of it can be seen from the darts alone. */
export type Ending = 'match' | 'leg' | 'last' | null

/** Tells what a visit that is complete would end. Given only to players who want to confirm their visits. */
export type Confirm = (visit: VisitInput) => Ending

/** The last dart was a touch in the same place. Another one right after it is not meant for this button. */
const TOO_SOON = 350

const ENDINGS = { match: 'match.endsMatch', leg: 'match.endsLeg', last: 'match.endsRound' } as const

/**
 * Lies over the keys once a visit is complete, so that it only counts after a last look. The darts above
 * stay within reach. Goes below the first row of the input, wherever that is.
 */
export function ConfirmVisit({
  points,
  remark,
  ending,
  onConfirm,
  onBack,
}: {
  /** What the visit is worth, where that is a number. */
  points?: number | string
  /** What it means: the rest, a bust, the checkout. */
  remark?: { tone: string; text: string; rest?: number }
  ending: Ending
  onConfirm: () => void
  /** Where there are no darts to take out. */
  onBack?: () => void
}) {
  const { t } = useTranslation()
  const panel = useRef<HTMLDivElement>(null)
  const [early, setEarly] = useState(true)

  useEffect(() => {
    const timer = setTimeout(() => setEarly(false), TOO_SOON)
    return () => clearTimeout(timer)
  }, [])

  useLayoutEffect(() => {
    const input = panel.current?.parentElement
    const row = input?.firstElementChild
    if (!panel.current || !input || !(row instanceof HTMLElement)) return
    const place = () => panel.current?.style.setProperty('top', `${row.offsetTop + row.offsetHeight}px`)
    place()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(place)
    observer.observe(input)
    return () => observer.disconnect()
  }, [])

  // What lies below it can be neither touched nor seen, so the keyboard must not reach it either. The key that was
  // touched last gives up the focus: Enter means this button now, unless another one is chosen from here.
  useLayoutEffect(() => {
    const input = panel.current?.parentElement
    if (document.activeElement instanceof HTMLElement && input?.contains(document.activeElement)) document.activeElement.blur()
    const covered = [...(input?.children ?? [])].slice(1).filter((e) => e !== panel.current)
    covered.forEach((e) => e.setAttribute('inert', ''))
    return () => covered.forEach((e) => e.removeAttribute('inert'))
  }, [])

  const confirm = useEffectEvent(() => {
    if (!early) onConfirm()
  })
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="dialog"]')) return
      // A dart to take out, or the way back.
      if (document.activeElement instanceof HTMLButtonElement) return
      e.preventDefault()
      confirm()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div ref={panel} className="confirm">
      <div className="confirm-result" role="status">
        {points === undefined ? null : <span className="confirm-points fig">{points}</span>}
        {remark ? (
          <span className={`confirm-remark tag-${remark.tone}`}>
            {remark.text}
            {remark.rest === undefined ? null : <span className="fig"> {remark.rest}</span>}
          </span>
        ) : null}
        {ending ? <span className="confirm-ending">{t(ENDINGS[ending])}</span> : null}
      </div>
      <Button variant="primary" size="lg" full className="confirm-key" disabled={early} onClick={onConfirm}>
        {t('match.confirmVisit')}
      </Button>
      {onBack ? (
        <Button variant="ghost" onClick={onBack}>
          {t('common.back')}
        </Button>
      ) : (
        <p className="small muted">{t('match.correctHint')}</p>
      )}
    </div>
  )
}

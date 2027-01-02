import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

const GAP = 8

/** A question mark that explains what it stands beside. So the page itself stays free of explanations. */
export function Hint({ about, children }: { about: string; children: ReactNode }) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const bubble = useRef<HTMLDivElement>(null)

  // Below the question mark, above it where there is no room, and never beyond the edge.
  useLayoutEffect(() => {
    if (!open || !button.current || !bubble.current) return
    const at = button.current.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = bubble.current
    const edge = 12
    const below = at.bottom + GAP
    const top = below + height > window.innerHeight - edge ? Math.max(edge, at.top - GAP - height) : below
    const left = Math.min(Math.max(edge, at.left + at.width / 2 - width / 2), window.innerWidth - edge - width)
    bubble.current.style.top = `${top}px`
    bubble.current.style.left = `${Math.max(edge, left)}px`
  }, [open, children])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const outside = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || (!button.current?.contains(e.target) && !bubble.current?.contains(e.target))) close()
    }
    // Before a dialog gets to know of it: that one stays open.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return (
    <>
      <button
        ref={button}
        type="button"
        className="hint-mark"
        aria-label={t('common.explain', { about })}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen((shown) => !shown)}
      >
        ?
      </button>
      {open
        ? createPortal(
            <div ref={bubble} id={id} role="note" className="hint-bubble">
              {children}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

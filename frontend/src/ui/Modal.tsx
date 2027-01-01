import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { IconClose } from './icons'
import { Button } from './primitives'
import './Modal.css'

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** What the tab key stops at. In a calendar that is one day of them all. */
const stopsIn = (panel: HTMLElement) => [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0)

/** Open dialogs, the topmost last. Only that one listens to the keyboard. */
const stack: symbol[] = []

export function Modal({
  open,
  title,
  onClose,
  footer,
  wide = false,
  dismissible = true,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  footer?: ReactNode
  wide?: boolean
  dismissible?: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    const focusables = panel ? stopsIn(panel) : []
    const first = focusables.find((el) => !el.dataset.closeBtn) ?? focusables[0]
    ;(first ?? panel)?.focus()

    const own = Symbol()
    stack.push(own)
    const onKeyDown = (event: KeyboardEvent) => {
      if (stack.at(-1) !== own) return
      if (event.key === 'Escape' && dismissible) {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key === 'Tab' && panel) {
        const list = stopsIn(panel)
        // While everything in it is disabled the dialog itself holds the focus.
        const head = list[0] ?? panel
        const tail = list.at(-1) ?? panel
        if (list.length === 0 || !panel.contains(document.activeElement)) {
          event.preventDefault()
          head.focus()
        } else if (event.shiftKey && document.activeElement === head) {
          event.preventDefault()
          tail.focus()
        } else if (!event.shiftKey && document.activeElement === tail) {
          event.preventDefault()
          head.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const top = stack.at(-1) === own
      stack.splice(stack.indexOf(own), 1)
      // A dialog closed below another one leaves the focus where it is.
      if (top) previousFocus.current?.focus()
    }
  }, [open, dismissible])

  // Phone: the sheet follows the finger at its header and closes when it is pulled down far enough.
  const dragFrom = useRef<number | null>(null)
  const drag = (event: PointerEvent) => {
    const panel = panelRef.current
    if (!panel || dragFrom.current === null) return
    const distance = Math.max(0, event.clientY - dragFrom.current)
    if (event.type === 'pointermove') {
      panel.style.transform = `translateY(${distance}px)`
      return
    }
    dragFrom.current = null
    panel.style.transform = ''
    if (event.type === 'pointerup' && distance > 90) onClose()
  }

  if (!open) return null

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        className={`modal-panel ${wide ? 'modal-wide' : ''}`}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div
          className="modal-header"
          onPointerDown={(e) => {
            if (!dismissible || e.pointerType === 'mouse' || (e.target as HTMLElement).closest('button')) return
            dragFrom.current = e.clientY
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={drag}
          onPointerUp={drag}
          onPointerCancel={drag}
        >
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          {dismissible ? (
            <Button
              variant="ghost"
              iconOnly
              data-close-btn="true"
              aria-label={t('common.close')}
              onClick={onClose}
            >
              <IconClose size={20} />
            </Button>
          ) : null}
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

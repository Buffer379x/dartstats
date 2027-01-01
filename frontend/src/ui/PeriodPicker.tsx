import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Calendar } from './Calendar'
import { fmtDate } from './format'
import { IconCalendar, IconChevronDown } from './icons'
import { useLayout } from './layout'
import { Modal } from './Modal'
import { daysOf, periodLabel, presetLabel, PRESETS, type Period } from './period'
import { Field } from './primitives'
import { useToday } from './useToday'

/** Chooses a stretch of days, the usual ones with one tap. Below the field, on a phone as a sheet. */
export function PeriodPicker({ label, value, onChange }: { label: string; value: Period; onChange: (period: Period) => void }) {
  const layout = useLayout()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [atEnd, setAtEnd] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const phone = layout === 'phone'

  const close = () => {
    setOpen(false)
    button.current?.focus()
  }

  useEffect(() => {
    if (!open || phone) return
    root.current?.querySelector<HTMLElement>('.picker-presets [aria-pressed="true"], .calendar [tabindex="0"]')?.focus()
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open, phone])

  const body = (
    <PeriodChoice
      value={value}
      onChange={(period, done) => {
        onChange(period)
        if (done) close()
      }}
    />
  )
  return (
    <Field label={label} htmlFor={id}>
      <div
        className="picker"
        ref={root}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !open || phone) return
          e.stopPropagation()
          close()
        }}
      >
        <button
          id={id}
          ref={button}
          type="button"
          className="input picker-field"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`${label}: ${periodLabel(value)}`}
          onClick={() => {
            // Wide as it is, it would run out of the window at the right.
            setAtEnd((button.current?.getBoundingClientRect().left ?? 0) + 540 > window.innerWidth)
            setOpen((shown) => !shown)
          }}
        >
          <IconCalendar size={18} />
          <span className="grow truncate">{periodLabel(value)}</span>
          <IconChevronDown size={16} />
        </button>
        {open && !phone ? (
          <div className={`picker-panel ${atEnd ? 'at-end' : ''}`} role="dialog" aria-label={label}>
            {body}
          </div>
        ) : null}
        {phone ? (
          <Modal open={open} title={label} onClose={close}>
            {body}
          </Modal>
        ) : null}
      </div>
    </Field>
  )
}

function PeriodChoice({ value, onChange }: { value: Period; onChange: (period: Period, done: boolean) => void }) {
  const { t } = useTranslation()
  const today = useToday()
  // The first day of two. Until the second one is there it stands for itself up to today.
  const [first, setFirst] = useState<string | null>(null)
  const { from, to } = daysOf(value)
  return (
    <div className="picker-body">
      <div className="picker-presets" role="group" aria-label={t('calendar.usual')}>
        {PRESETS.map((preset) => (
          <button key={preset} type="button" aria-pressed={value.preset === preset} onClick={() => onChange({ preset }, true)}>
            {presetLabel(preset)}
          </button>
        ))}
      </div>
      <div>
        <Calendar
          label={t('calendar.own')}
          from={first ?? from}
          to={first ? undefined : (to ?? (from ? today : undefined))}
          pending={first !== null}
          range
          max={today}
          onSelect={(day) => {
            if (first === null) {
              setFirst(day)
              return
            }
            const [low, high] = day < first ? [day, first] : [first, day]
            onChange({ preset: 'custom', from: low, to: high }, true)
          }}
        />
        <p className="picker-hint" role="status">{first ? t('calendar.last', { date: fmtDate(first) }) : t('calendar.first')}</p>
      </div>
    </div>
  )
}

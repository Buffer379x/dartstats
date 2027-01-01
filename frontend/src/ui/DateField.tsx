import { useRef, useState } from 'react'
import { Calendar } from './Calendar'
import { fmtDate } from './format'
import { IconCalendar, IconChevronDown } from './icons'

/** One day. The calendar opens below, so that it also has room in a dialog. */
export function DateField({ id, label, value, max, onChange }: { id: string; label: string; value: string; max: string; onChange: (day: string) => void }) {
  const [open, setOpen] = useState(false)
  const field = useRef<HTMLButtonElement>(null)
  const close = () => {
    setOpen(false)
    field.current?.focus()
  }
  return (
    <div
      className="date-field"
      onKeyDown={(e) => {
        // Only the calendar, not the dialog around it with everything typed there.
        if (e.key !== 'Escape' || !open) return
        e.stopPropagation()
        close()
      }}
    >
      <button ref={field} id={id} type="button" className="input picker-field" aria-expanded={open} aria-label={`${label}: ${fmtDate(value)}`} onClick={() => setOpen((shown) => !shown)}>
        <IconCalendar size={18} />
        <span className="grow">{fmtDate(value)}</span>
        <IconChevronDown size={16} />
      </button>
      {open ? (
        <Calendar
          label={label}
          from={value}
          max={max}
          onSelect={(day) => {
            onChange(day)
            close()
          }}
        />
      ) : null}
    </div>
  )
}

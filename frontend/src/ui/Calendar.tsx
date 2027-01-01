import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { dayOf } from './dates'
import { fmtFullDay, fmtMonthLong, monthNames, weekdays, weekStart } from './format'
import { IconChevronLeft, IconChevronRight } from './icons'
import { Button } from './primitives'
import './Calendar.css'

const parse = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const shifted = (day: string, days: number) => {
  const date = parse(day)
  return dayOf(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days))
}
/** The same day some months on, or the last one of a month that is shorter. */
const monthsOn = (day: string, months: number) => {
  const date = parse(day)
  const last = new Date(date.getFullYear(), date.getMonth() + months + 1, 0).getDate()
  return dayOf(new Date(date.getFullYear(), date.getMonth() + months, Math.min(date.getDate(), last)))
}

/** One month of days to choose from. The days of a stretch are marked, and the one the pointer would make. */
export function Calendar({
  from,
  to,
  pending = false,
  range = false,
  max,
  label,
  onSelect,
}: {
  from?: string
  to?: string
  /** The first day is chosen, the last one not yet. */
  pending?: boolean
  /** Two days are chosen, not one. */
  range?: boolean
  max: string
  label: string
  onSelect: (day: string) => void
}) {
  const { t } = useTranslation()
  // The day the keyboard is at. What is shown is its month.
  const [at, setAt] = useState(to || from || max)
  const [choosingMonth, setChoosingMonth] = useState(false)
  const [pointed, setPointed] = useState<string | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const moved = useRef(false)

  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }, [at, choosingMonth])

  const go = (day: string) => setAt(day > max ? max : day)
  const shown = parse(at)
  const [year, month] = [shown.getFullYear(), shown.getMonth()]
  const first = new Date(year, month, 1)
  const lead = (first.getDay() - weekStart() + 7) % 7
  const length = new Date(year, month + 1, 0).getDate()
  const weeks: (string | null)[][] = []
  for (let i = -lead; i < length; i += 7) {
    weeks.push(Array.from({ length: 7 }, (_, n) => (i + n < 0 || i + n >= length ? null : dayOf(new Date(year, month, i + n + 1)))))
  }
  const last = max.slice(0, 7)
  const end = pending && from ? (pointed ?? from) : (to ?? from)
  const [low, high] = from && end && end < from ? [end, from] : [from, end]

  const onKeyDown = (e: KeyboardEvent) => {
    const weekday = (shown.getDay() - weekStart() + 7) % 7
    const moves: Record<string, () => string> = {
      ArrowLeft: () => shifted(at, -1),
      ArrowRight: () => shifted(at, 1),
      ArrowUp: () => shifted(at, -7),
      ArrowDown: () => shifted(at, 7),
      Home: () => shifted(at, -weekday),
      End: () => shifted(at, 6 - weekday),
      PageUp: () => monthsOn(at, e.shiftKey ? -12 : -1),
      PageDown: () => monthsOn(at, e.shiftKey ? 12 : 1),
    }
    const next = moves[e.key]?.()
    if (next === undefined) return
    e.preventDefault()
    moved.current = true
    setPointed(next > max ? max : next)
    go(next)
  }

  const step = choosingMonth ? 12 : 1
  const atEnd = choosingMonth ? `${year}` >= max.slice(0, 4) : at.slice(0, 7) >= last
  return (
    <div className="calendar" role="group" aria-label={label}>
      <div className="calendar-head">
        <Button variant="ghost" iconOnly aria-label={t(choosingMonth ? 'calendar.previousYear' : 'calendar.previousMonth')} onClick={() => go(monthsOn(at, -step))}>
          <IconChevronLeft size={20} />
        </Button>
        <button type="button" className="calendar-title" aria-expanded={choosingMonth} onClick={() => setChoosingMonth((open) => !open)}>
          <span aria-live="polite">{choosingMonth ? year : fmtMonthLong(at)}</span>
          <span className="sr-only">, {t('calendar.chooseMonth')}</span>
        </button>
        <Button variant="ghost" iconOnly disabled={atEnd} aria-label={t(choosingMonth ? 'calendar.nextYear' : 'calendar.nextMonth')} onClick={() => go(monthsOn(at, step))}>
          <IconChevronRight size={20} />
        </Button>
      </div>
      {choosingMonth ? (
        <div className="calendar-months">
          {monthNames().map((name, i) => {
            const day = `${year}-${String(i + 1).padStart(2, '0')}`
            return (
              <button
                key={name}
                type="button"
                className="calendar-month"
                aria-pressed={i === month}
                disabled={day > last}
                onClick={() => {
                  moved.current = true
                  go(monthsOn(at, i - month))
                  setChoosingMonth(false)
                }}
              >
                {name}
              </button>
            )
          })}
        </div>
      ) : (
        <div role="grid" ref={grid} aria-multiselectable={range || undefined} aria-label={fmtMonthLong(at)} className="calendar-grid" onKeyDown={onKeyDown} onPointerLeave={() => setPointed(null)}>
          <div role="row" className="calendar-week">
            {weekdays().map(({ short, long }) => (
              <span key={long} role="columnheader" aria-label={long} className="calendar-weekday">{short}</span>
            ))}
          </div>
          {weeks.map((week, n) => (
            <div key={n} role="row" className="calendar-week">
              {week.map((day, i) => {
                if (!day) return <span key={i} role="gridcell" />
                const inside = low !== undefined && high !== undefined && day >= low && day <= high
                const classes = ['calendar-day', inside ? 'inside' : '', inside && day === low ? 'low' : '', inside && day === high ? 'high' : ''].filter(Boolean).join(' ')
                return (
                  <span key={i} role="gridcell" aria-selected={pending ? day === from : inside} className={classes}>
                    <button
                      type="button"
                      tabIndex={day === at ? 0 : -1}
                      disabled={day > max}
                      aria-label={fmtFullDay(day)}
                      aria-current={day === max ? 'date' : undefined}
                      onPointerEnter={() => setPointed(day)}
                      onClick={() => {
                        setAt(day)
                        setPointed(null)
                        onSelect(day)
                      }}
                    >
                      {Number(day.slice(8))}
                    </button>
                  </span>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

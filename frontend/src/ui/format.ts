import i18n from '../i18n'

export const NULL_DISPLAY = '–'

function localeTag(): string {
  return i18n.language?.startsWith('de') ? 'de-DE' : 'en-US'
}

export function fmtInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NULL_DISPLAY
  return new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 0 }).format(value)
}

export function fmtDec(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NULL_DISPLAY
  return new Intl.NumberFormat(localeTag(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

export function fmtPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NULL_DISPLAY
  return new Intl.NumberFormat(localeTag(), {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

/** A day without a time is that day everywhere. As a point in time it would be midnight in London. */
function parse(iso: string): Date {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(iso)
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return NULL_DISPLAY
  const date = parse(iso)
  if (Number.isNaN(date.getTime())) return NULL_DISPLAY
  return new Intl.DateTimeFormat(localeTag(), { dateStyle: 'medium' }).format(date)
}

/** Today and yesterday in words, older days as a date. */
export function fmtDay(iso: string): string {
  const date = parse(iso)
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const ago = Math.round((midnight(new Date()) - midnight(date)) / 86_400_000)
  if (ago === 0 || ago === 1) return new Intl.RelativeTimeFormat(localeTag(), { numeric: 'auto' }).format(-ago, 'day')
  return new Intl.DateTimeFormat(localeTag(), {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
  }).format(date)
}

export function fmtMonth(iso: string): string {
  return new Intl.DateTimeFormat(localeTag(), { month: 'short', year: 'numeric' }).format(parse(iso))
}

export function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return NULL_DISPLAY
  const date = parse(iso)
  if (Number.isNaN(date.getTime())) return NULL_DISPLAY
  return new Intl.DateTimeFormat(localeTag(), { day: '2-digit', month: '2-digit' }).format(date)
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return NULL_DISPLAY
  const date = parse(iso)
  if (Number.isNaN(date.getTime())) return NULL_DISPLAY
  return new Intl.DateTimeFormat(localeTag(), { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return NULL_DISPLAY
  const units = ['B', 'KB', 'MB', 'GB']
  let size = bytes
  let idx = 0
  while (size >= 1024 && idx < units.length - 1) {
    size /= 1024
    idx++
  }
  return `${fmtDec(size, idx === 0 ? 0 : 1)} ${units[idx]}`
}

export function errorText(error: unknown, fallbackKey = 'errors.unknown'): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    const key = `errors.${error.code}`
    if (i18n.exists(key)) return i18n.t(key)
  }
  return i18n.t(fallbackKey)
}

export function formatDartLabel(code: string): string {
  if (code === 'M') return 'Miss'
  if (code === 'SB') return '25'
  if (code === 'DB') return 'Bull'
  return code
}

/** As players say it: a single is just its number. */
export function dartShort(code: string): string {
  return /^S\d/.test(code) ? code.slice(1) : formatDartLabel(code)
}

export function formatDoubleLabel(segment: number): string {
  return segment === 25 ? 'Bull' : `D${segment}`
}

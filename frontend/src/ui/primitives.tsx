import type { ButtonHTMLAttributes, ComponentProps, HTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { Hint } from './Hint'
import { IconOffline, TopicMark, type Topic } from './icons'
import './primitives.css'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: the one main action of a screen. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft'
  size?: 'sm' | 'md' | 'lg'
  iconOnly?: boolean
  full?: boolean
}

export function Button({
  variant = 'secondary',
  size = 'md',
  iconOnly = false,
  full = false,
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const classes = [
    'btn',
    `btn-${variant}`,
    size !== 'md' ? `btn-${size}` : '',
    iconOnly ? 'btn-icon' : '',
    full ? 'btn-full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')
  return <button type={type} className={classes} {...props} />
}

/** A panel without a heading. Inside a section or a dialog it only holds its rows together. */
export function Block({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`block ${className}`.trim()} {...props} />
}

/** A panel: a heading and everything that belongs to it. Inside another one, and in a dialog, only a part of it. */
export function Section({
  title,
  topic,
  hint,
  aside,
  className = '',
  children,
}: {
  title?: string
  /** Behind a question mark beside the heading. */
  hint?: ReactNode
  /** What the figures on it are about. Marks the heading. */
  topic?: Topic
  /** Next to the heading: a link, a button or a short remark. */
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`section ${className}`.trim()}>
      {title ? (
        <div className="section-head">
          <div className="section-name">
            {topic ? <TopicMark topic={topic} /> : null}
            <h2 className="section-title">{title}</h2>
            {hint ? <Hint about={title}>{hint}</Hint> : null}
          </div>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  )
}

/** One line of a panel of settings: what it is, what it does, and the control at the right. */
export function Setting({ label, hint, wide = false, htmlFor, children }: { label: string; hint?: ReactNode; wide?: boolean; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="setting">
      <div className="setting-text">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
        {hint ? <Hint about={label}>{hint}</Hint> : null}
      </div>
      <div className={`setting-control ${wide ? 'setting-wide' : ''}`}>{children}</div>
    </div>
  )
}

export type Outcome = 'won' | 'lost' | 'live' | 'neutral'

export function OutcomeTag({ outcome, children }: { outcome: Outcome; children: ReactNode }) {
  return <span className={`outcome outcome-${outcome}`}>{children}</span>
}

/** Somebody without an account. Stands out, so that nobody takes them for a member. */
export function GuestTag() {
  const { t } = useTranslation()
  return <span className="guest-tag">{t('common.guest')}</span>
}

/** A state in one word. Colour only where something has to be noticed. */
export function Tag({ tone = 'neutral', children }: { tone?: 'neutral' | 'green' | 'warning' | 'danger'; children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>
}

export function Figure({
  label,
  value,
  other,
  sub,
  size = 'md',
}: {
  label: string
  value: ReactNode
  /** The same figure of the player compared with. */
  other?: string
  sub?: ReactNode
  size?: 'md' | 'lg'
}) {
  return (
    <div className="figure">
      <span className={`figure-value fig ${size === 'lg' ? 'fig-xl' : 'fig-lg'}`}>
        <span>{value}</span>
        {other !== undefined ? <span className="figure-other">{other}</span> : null}
      </span>
      <span className="figure-label">{label}</span>
      {sub ? <span className="figure-sub">{sub}</span> : null}
    </div>
  )
}

export function Field({
  label,
  htmlFor,
  explanation,
  hint,
  error,
  children,
}: {
  label: string
  htmlFor?: string
  /** Behind a question mark. */
  explanation?: ReactNode
  /** What to watch out for while typing. */
  hint?: string
  error?: string | null
  children: ReactNode
}) {
  // Without a control to point to, the label is a heading and the group inside carries its own name.
  const Label = htmlFor ? 'label' : 'span'
  return (
    <div className="field">
      <div className="field-label">
        <Label htmlFor={htmlFor}>{label}</Label>
        {explanation ? <Hint about={label}>{explanation}</Hint> : null}
      </div>
      {children}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="field-hint">{hint}</span>
      ) : null}
    </div>
  )
}

export function TextInput({ className = '', ...props }: ComponentProps<'input'>) {
  return <input className={`input ${className}`.trim()} {...props} />
}

export function SelectInput({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`input select ${className}`.trim()} {...props} />
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
  id,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  id?: string
}) {
  return (
    <div className="toggle-row">
      <div className="setting-text">
        <label htmlFor={id}>{label}</label>
        {hint ? <Hint about={label}>{hint}</Hint> : null}
        {hint && id ? <span id={`${id}-hint`} hidden>{hint}</span> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hint && id ? `${id}-hint` : undefined}
        disabled={disabled}
        className="toggle-track"
        onClick={() => onChange(!checked)}
      >
        <span className="toggle-thumb" />
      </button>
    </div>
  )
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  full = false,
  scroll = false,
  ariaLabel,
}: {
  options: { value: T; label: string; disabled?: boolean }[]
  value: T
  onChange: (value: T) => void
  full?: boolean
  /** For many options: one line that moves sideways instead of several lines. */
  scroll?: boolean
  ariaLabel?: string
}) {
  return (
    <div className={`segmented ${full ? 'segmented-full' : ''} ${scroll ? 'segmented-scroll' : ''}`} role="group" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className="segmented-btn"
          aria-pressed={value === opt.value}
          disabled={opt.disabled}
          onClick={(e) => {
            if (scroll) e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' })
            onChange(opt.value)
          }}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

/** Larger choices, all visible at once. */
export function Choices<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  columns = 3,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  ariaLabel: string
  columns?: 2 | 3
}) {
  return (
    <div className={`choices ${columns === 2 ? 'choices-2' : ''}`} role="group" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button key={opt.value} type="button" className="choice" aria-pressed={value === opt.value} onClick={() => onChange(opt.value)}>
          {opt.label}
        </button>
      ))}
    </div>
  )
}

export function Stepper({
  label,
  hint,
  value,
  min,
  max,
  onStep,
}: {
  label: string
  hint?: ReactNode
  value: number
  min: number
  max: number
  onStep: (direction: -1 | 1) => void
}) {
  return (
    <div className="stepper-row">
      <span className="setting-text">
        {label}
        {hint ? <Hint about={label}>{hint}</Hint> : null}
      </span>
      <div className="stepper" role="group" aria-label={label}>
        <button type="button" className="stepper-btn" aria-label={`${label} -`} disabled={value <= min} onClick={() => onStep(-1)}>
          −
        </button>
        <output className="stepper-val fig fig-md">{value}</output>
        <button type="button" className="stepper-btn" aria-label={`${label} +`} disabled={value >= max} onClick={() => onStep(1)}>
          +
        </button>
      </div>
    </div>
  )
}

export function LoadingState({ label }: { label?: string }) {
  const { t } = useTranslation()
  return (
    <div className="state-box" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="sr-only">{label ?? t('common.loading')}</span>
    </div>
  )
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="state-box">
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="state-box" role="alert">
      <p className="state-error">{message}</p>
      {onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      ) : null}
    </div>
  )
}

export function Notice({
  tone = 'neutral',
  role = 'status',
  children,
}: {
  tone?: 'neutral' | 'warning' | 'danger'
  role?: 'status' | 'alert'
  children: ReactNode
}) {
  return (
    <div className={`notice notice-${tone}`} role={role}>
      {children}
    </div>
  )
}

export function OfflineBanner({ message }: { message?: string }) {
  const { t } = useTranslation()
  return (
    <Notice tone="warning">
      <IconOffline size={20} />
      <span>{message ?? t('common.offlineNotice')}</span>
    </Notice>
  )
}

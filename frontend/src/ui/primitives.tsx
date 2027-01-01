import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { IconOffline } from './icons'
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

/** A surface for things that are operated together. What is only read stays on the ground. */
export function Block({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`block ${className}`.trim()} {...props} />
}

export function Section({
  title,
  aside,
  className = '',
  children,
}: {
  title?: string
  /** Next to the heading: a link or a short remark. */
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`section ${className}`.trim()}>
      {title ? (
        <div className="section-head">
          <h2 className="section-title">{title}</h2>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  )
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
  hint,
  error,
  children,
}: {
  label: string
  htmlFor?: string
  hint?: string
  error?: string | null
  children: ReactNode
}) {
  // Without a control to point to, the label is a heading and the group inside carries its own name.
  const Label = htmlFor ? 'label' : 'span'
  return (
    <div className="field">
      <Label className="field-label" htmlFor={htmlFor}>
        {label}
      </Label>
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

export function TextInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`input ${className}`.trim()} {...props} />
}

export function SelectInput({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`input select ${className}`.trim()} {...props} />
}

export function Toggle({
  label,
  checked,
  onChange,
  disabled,
  id,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  id?: string
}) {
  return (
    <div className="toggle-row">
      <label htmlFor={id} className="grow">
        {label}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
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
        <button key={opt.value} type="button" className={`choice ${/^\d/.test(opt.label) ? '' : 'choice-word'}`} aria-pressed={value === opt.value} onClick={() => onChange(opt.value)}>
          {opt.label}
        </button>
      ))}
    </div>
  )
}

export function Stepper({
  label,
  value,
  min,
  max,
  onStep,
}: {
  label: string
  value: number
  min: number
  max: number
  onStep: (direction: -1 | 1) => void
}) {
  return (
    <div className="stepper-row">
      <span>{label}</span>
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

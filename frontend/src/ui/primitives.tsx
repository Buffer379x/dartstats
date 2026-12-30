import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { IconOffline, IconWarning } from './icons'
import './primitives.css'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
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

export function Card({
  compact = false,
  className = '',
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { compact?: boolean }) {
  return (
    <div className={`card ${compact ? 'card-compact' : ''} ${className}`.trim()} {...props}>
      {children}
    </div>
  )
}

export function Badge({
  tone = 'neutral',
  className = '',
  children,
}: {
  tone?: 'neutral' | 'primary' | 'accent' | 'warning' | 'danger'
  className?: string
  children: ReactNode
}) {
  return <span className={`badge badge-${tone} ${className}`.trim()}>{children}</span>
}

export function StatTile({
  label,
  value,
  sub,
  highlight = false,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  highlight?: boolean
}) {
  return (
    <div className="stat-tile">
      <span className="stat-label">{label}</span>
      <span className="stat-value tabular" style={highlight ? { color: 'var(--primary)' } : undefined}>
        {value}
      </span>
      {sub ? <span className="stat-sub">{sub}</span> : null}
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
  return (
    <div className="field">
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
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
  return <select className={`select ${className}`.trim()} {...props} />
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
      <label htmlFor={id} style={{ cursor: disabled ? 'default' : 'pointer', flex: 1 }}>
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
  wrap = false,
  ariaLabel,
}: {
  options: { value: T; label: string; disabled?: boolean }[]
  value: T
  onChange: (value: T) => void
  full?: boolean
  /** For many options: use several rows on a phone instead of scrolling sideways. */
  wrap?: boolean
  ariaLabel?: string
}) {
  return (
    <div className={`segmented ${full ? 'segmented-full' : ''} ${wrap ? 'segmented-wrap' : ''}`} role="group" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className="segmented-btn"
          aria-pressed={value === opt.value}
          disabled={opt.disabled}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

export function LoadingState({ label }: { label?: string }) {
  const { t } = useTranslation()
  return (
    <div className="state-box" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="state-box">
      <h3>{title}</h3>
      {description ? <p style={{ maxWidth: 360 }}>{description}</p> : null}
      {action}
    </div>
  )
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="state-box" role="alert">
      <IconWarning size={24} style={{ color: 'var(--danger)' }} />
      <p style={{ color: 'var(--text)', maxWidth: 380 }}>{message}</p>
      {onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      ) : null}
    </div>
  )
}

export function OfflineBanner({ message }: { message?: string }) {
  const { t } = useTranslation()
  return (
    <div className="notice notice-warning" role="status">
      <IconOffline size={18} style={{ flexShrink: 0, marginTop: 2 }} />
      <span>{message ?? t('common.offlineNotice')}</span>
    </div>
  )
}

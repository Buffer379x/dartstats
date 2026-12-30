import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TotalVisitInput, X01Config } from '../../engine'
import { IconBackspace, IconUndo } from '../../ui/icons'
import { Badge, Button } from '../../ui/primitives'
import { VisitDetailsSheet } from './VisitDetailsSheet'
import { evaluateQuickTotal, getQuickVisitPrompt, type QuickVisitPrompt } from './visitLogic'

const COMMON_SCORES = [26, 41, 45, 60, 85, 100] as const

interface QuickKeypadProps {
  participant: string
  before: number
  opened: boolean
  config: X01Config
  canUndo: boolean
  disabled?: boolean
  onCommit: (visit: TotalVisitInput) => void
  onUndo: () => void
  onPreviewChange?: (points: number | null) => void
  onBusyChange?: (busy: boolean) => void
}

interface PendingVisit {
  total: number | null
  bust: boolean
  prompt: QuickVisitPrompt
}

export function QuickKeypad({
  participant,
  before,
  opened,
  config,
  canUndo,
  disabled = false,
  onCommit,
  onUndo,
  onPreviewChange,
  onBusyChange,
}: QuickKeypadProps) {
  const { t } = useTranslation()
  const [digits, setDigits] = useState('')
  const [pending, setPending] = useState<PendingVisit | null>(null)

  const typed = digits === '' ? null : Number.parseInt(digits, 10)
  const preview = typed !== null ? evaluateQuickTotal(before, opened, typed, config) : null

  useEffect(() => {
    onPreviewChange?.(preview?.valid ? preview.after : null)
  }, [preview?.valid, preview?.after, onPreviewChange])

  useEffect(() => {
    onBusyChange?.(digits !== '' || pending !== null)
  }, [digits, pending, onBusyChange])

  const submitScore = useCallback(
    (value: number | null, forceBust: boolean) => {
      if (disabled) return
      let bust = forceBust
      let total = value
      if (!forceBust && value !== null) {
        const check = evaluateQuickTotal(before, opened, value, config)
        if (!check.valid) return
        if (check.isBust) {
          bust = true
          total = null
        }
      }
      const prompt = getQuickVisitPrompt(before, opened, total, bust, config)
      if (prompt.needsSheet) {
        setPending({ total, bust, prompt })
      } else {
        onCommit({
          participant,
          kind: 'total',
          total: bust ? null : total,
          bust: bust || undefined,
        })
        setDigits('')
      }
    },
    [disabled, before, opened, config, onCommit, participant],
  )

  const pressDigit = useCallback(
    (d: string) => {
      if (disabled || pending) return
      setDigits((prev) => {
        if (prev.length >= 3) return prev
        const next = prev === '0' ? d : prev + d
        if (Number.parseInt(next, 10) > 180) return prev
        return next
      })
    },
    [disabled, pending],
  )

  const pressBackspace = useCallback(() => {
    if (disabled || pending) return
    setDigits((prev) => prev.slice(0, -1))
  }, [disabled, pending])

  // Keyboard shortcuts for quick scoring on desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabled || pending) return
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (document.querySelector('[role="dialog"]')) return

      if (e.key >= '0' && e.key <= '9' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        pressDigit(e.key)
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        pressBackspace()
      } else if (e.key === 'Enter' && typed !== null && preview?.valid) {
        e.preventDefault()
        submitScore(typed, false)
      } else if ((e.key === 'b' || e.key === 'B') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        submitScore(null, true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, pending, pressDigit, pressBackspace, typed, preview, submitScore])

  const invalid = preview !== null && !preview.valid

  return (
    <div className="keypad-wrap">
      <div className={`keypad-display ${invalid ? 'invalid' : ''}`}>
        <span className="keypad-typed" data-testid="quick-display">
          {digits === '' ? '0' : digits}
        </span>
        <div className="row">
          {preview ? (
            !preview.valid ? (
              <Badge tone="danger">{t('match.impossibleScore')}</Badge>
            ) : preview.isBust ? (
              <Badge tone="danger">{t('match.bust')}</Badge>
            ) : preview.isFinish ? (
              <Badge tone="primary">{t('match.checkoutLabel')}</Badge>
            ) : (
              <span className="keypad-preview">{t('match.restPreview', { value: preview.after })}</span>
            )
          ) : (
            <span className="keypad-preview">{t('match.restPreview', { value: before })}</span>
          )}
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={t('match.clear')}
            disabled={disabled || digits === ''}
            onClick={pressBackspace}
          >
            <IconBackspace size={18} />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            iconOnly
            aria-label={t('match.undo')}
            disabled={disabled || !canUndo}
            onClick={onUndo}
          >
            <IconUndo size={18} />
          </Button>
        </div>
      </div>

      {/* Common scores */}
      <div className="keypad-presets">
        {COMMON_SCORES.map((score) => (
          <button
            key={score}
            type="button"
            className="preset-key"
            disabled={disabled}
            onClick={() => submitScore(score, false)}
          >
            {score}
          </button>
        ))}
      </div>

      {/* Numeric keypad */}
      <div className="keypad-grid">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            className="num-key"
            disabled={disabled}
            onClick={() => pressDigit(d)}
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          className="num-key num-key-bust"
          disabled={disabled}
          onClick={() => submitScore(null, true)}
        >
          {t('match.bust')}
        </button>
        <button
          type="button"
          className="num-key"
          disabled={disabled}
          onClick={() => pressDigit('0')}
        >
          0
        </button>
        <button
          type="button"
          className="num-key num-key-ok"
          disabled={disabled || typed === null || !preview?.valid}
          onClick={() => {
            if (typed !== null) submitScore(typed, false)
          }}
        >
          {t('match.submit')}
        </button>
      </div>

      {pending ? (
        <VisitDetailsSheet
          open
          prompt={pending.prompt}
          onCancel={() => setPending(null)}
          onConfirm={({ dartsUsed, doubleAttempts }) => {
            onCommit({
              participant,
              kind: 'total',
              total: pending.bust ? null : pending.total,
              bust: pending.bust || undefined,
              dartsUsed: pending.prompt.askDarts ? dartsUsed : undefined,
              doubleAttempts: pending.prompt.askAttempts ? doubleAttempts : undefined,
            })
            setPending(null)
            setDigits('')
          }}
        />
      ) : null}
    </div>
  )
}

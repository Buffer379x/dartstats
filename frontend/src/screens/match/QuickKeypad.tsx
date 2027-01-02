import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TotalVisitInput, X01Config } from '../../engine'
import { IconBackspace, IconUndo } from '../../ui/icons'
import { ConfirmVisit, type Confirm } from './ConfirmVisit'
import { RedoKey, type Redo } from './DartSlots'
import { VisitDetailsSheet } from './VisitDetailsSheet'
import { evaluateQuickTotal, getQuickVisitPrompt, type QuickVisitPrompt } from './visitLogic'

const COMMON_SCORES = [26, 41, 45, 60, 85, 100] as const

interface QuickKeypadProps {
  participant: string
  before: number
  opened: boolean
  config: X01Config
  /** Points so far in a mode that counts up. Then there is no rest and no bust. */
  collected?: number
  /** With it nothing counts at the first touch: a sum has its OK, and a bust is asked for. */
  confirm?: Confirm
  canUndo: boolean
  redo?: Redo
  disabled?: boolean
  onCommit: (visit: TotalVisitInput) => void
  onUndo: () => void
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
  collected,
  confirm,
  canUndo,
  redo,
  disabled = false,
  onCommit,
  onUndo,
  onBusyChange,
}: QuickKeypadProps) {
  const { t } = useTranslation()
  const [digits, setDigits] = useState('')
  const [pending, setPending] = useState<PendingVisit | null>(null)
  const [asking, setAsking] = useState(false)

  const typed = digits === '' ? null : Number.parseInt(digits, 10)
  const preview = typed !== null ? evaluateQuickTotal(before, opened, typed, config) : null

  useEffect(() => {
    onBusyChange?.(digits !== '' || pending !== null || asking)
  }, [digits, pending, asking, onBusyChange])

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

  const pressBust = useCallback(() => {
    // The dialog about the darts has a button of its own.
    if (confirm && !getQuickVisitPrompt(before, opened, null, true, config).needsSheet) setAsking(true)
    else submitScore(null, true)
  }, [confirm, before, opened, config, submitScore])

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
      if (disabled || pending || asking) return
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
      } else if (collected === undefined && (e.key === 'b' || e.key === 'B') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        pressBust()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, pending, asking, pressDigit, pressBackspace, typed, preview, collected, submitScore, pressBust])

  const remark = !preview
    ? null
    : !preview.valid
      ? { tone: 'danger', text: t('match.impossibleScore') }
      : preview.isBust
        ? { tone: 'danger', text: t('match.bust') }
        : preview.isFinish
          ? { tone: 'green', text: t('match.checkoutLabel') }
          : collected !== undefined
            ? { tone: 'neutral', text: t('match.cricketPoints'), rest: collected + (typed ?? 0) }
            : { tone: 'neutral', text: t('match.rest'), rest: preview.after }

  return (
    <div className="score-input">
      <div className="entry">
        <span className={`entry-value fig ${digits === '' ? 'entry-empty' : ''}`} data-testid="quick-display">
          {digits === '' ? '0' : digits}
        </span>
        {redo && digits === '' ? (
          <RedoKey redo={redo} disabled={disabled} />
        ) : (
          <span className={`entry-remark tag-${remark?.tone ?? 'neutral'}`} role="status">
            {remark?.text}
            {remark?.rest !== undefined ? <span className="fig"> {remark.rest}</span> : null}
          </span>
        )}
        {/* One key takes back: digits as long as there are some, then the previous visit. */}
        {digits !== '' ? (
          <button type="button" className="key key-icon" aria-label={t('match.clear')} disabled={disabled} onClick={pressBackspace}>
            <IconBackspace size={22} />
          </button>
        ) : (
          <button type="button" className="key key-icon" aria-label={t('match.undo')} disabled={disabled || asking || !canUndo} onClick={onUndo}>
            <IconUndo size={22} />
          </button>
        )}
      </div>

      <div className="keys keys-presets">
        {COMMON_SCORES.map((score) => (
          <button key={score} type="button" className="key key-flat" disabled={disabled} onClick={() => (confirm ? setDigits(String(score)) : submitScore(score, false))}>
            {score}
          </button>
        ))}
      </div>

      <div className="keys keys-numbers">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" className="key" disabled={disabled} onClick={() => pressDigit(d)}>
            {d}
          </button>
        ))}
        {collected === undefined ? (
          <button type="button" className="key key-word key-bust" disabled={disabled} onClick={pressBust}>
            {t('match.bust')}
          </button>
        ) : null}
        <button type="button" className={`key ${collected === undefined ? '' : 'key-wide'}`} disabled={disabled} onClick={() => pressDigit('0')}>
          0
        </button>
        <button
          type="button"
          className="key key-word key-ok"
          disabled={disabled || typed === null || !preview?.valid}
          onClick={() => {
            if (typed !== null) submitScore(typed, false)
          }}
        >
          {t('match.submit')}
        </button>
      </div>

      {confirm && asking ? (
        <ConfirmVisit
          remark={{ tone: 'danger', text: t('match.bust') }}
          ending={confirm({ participant, kind: 'total', total: null, bust: true })}
          onConfirm={() => submitScore(null, true)}
          onBack={() => setAsking(false)}
        />
      ) : null}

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

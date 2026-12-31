import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal } from '../../ui/Modal'
import { Button } from '../../ui/primitives'
import type { QuickVisitPrompt } from './visitLogic'

interface VisitDetailsSheetProps {
  open: boolean
  prompt: QuickVisitPrompt
  onCancel: () => void
  onConfirm: (result: { dartsUsed: number | null; doubleAttempts: number | null }) => void
}

function VisitDetailsSheetContent({
  prompt,
  onCancel,
  onConfirm,
}: Omit<VisitDetailsSheetProps, 'open'>) {
  const { t } = useTranslation()
  const minDarts = prompt.minDarts ?? 1
  const initialDarts = prompt.askDarts ? minDarts : 3
  const [dartsUsed, setDartsUsed] = useState<number>(initialDarts)
  const [attempts, setAttempts] = useState<number | null>(prompt.isFinish ? 1 : null)

  const maxAttempts = prompt.askDarts ? dartsUsed : 3
  const minAttempts = prompt.isFinish ? 1 : 0
  const attemptChoices: number[] = []
  for (let i = minAttempts; i <= maxAttempts; i++) attemptChoices.push(i)

  const dartChoices: number[] = []
  if (prompt.askDarts) {
    for (let i = minDarts; i <= 3; i++) dartChoices.push(i)
  }

  const effectiveAttempts =
    attempts !== null && (attempts > maxAttempts || attempts < minAttempts) ? maxAttempts : attempts

  return (
    <div className="stack">
      {prompt.askDarts ? (
        <div className="stack-sm">
          <span className="field-label">{t('match.dartsUsed')}</span>
          <div className="keys keys-auto" role="group" aria-label={t('match.dartsUsed')}>
            {dartChoices.map((n) => (
              <button
                key={n}
                type="button"
                className="key key-flat"
                aria-pressed={dartsUsed === n}
                onClick={() => {
                  setDartsUsed(n)
                  if (attempts !== null && attempts > n) setAttempts(n)
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {prompt.askAttempts ? (
        <div className="stack-sm">
          <span className="field-label">{t('match.doubleAttempts')}</span>
          <div className="keys keys-auto" role="group" aria-label={t('match.doubleAttempts')}>
            {attemptChoices.map((n) => (
              <button
                key={n}
                type="button"
                className="key key-flat"
                aria-pressed={effectiveAttempts === n}
                onClick={() => setAttempts(n)}
              >
                {n}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="key key-word key-flat"
            aria-pressed={effectiveAttempts === null}
            onClick={() => setAttempts(null)}
          >
            {t('match.notRecorded')}
          </button>
        </div>
      ) : null}

      <div className="form-actions">
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="primary"
          onClick={() =>
            onConfirm({
              dartsUsed: prompt.askDarts ? dartsUsed : null,
              doubleAttempts: prompt.askAttempts ? effectiveAttempts : null,
            })
          }
        >
          {t('common.confirm')}
        </Button>
      </div>
    </div>
  )
}

export function VisitDetailsSheet(props: VisitDetailsSheetProps) {
  const { t } = useTranslation()
  return (
    <Modal
      open={props.open}
      title={props.prompt.isFinish ? t('match.checkoutDetailsTitle') : t('match.detailsTitle')}
      onClose={props.onCancel}
    >
      {props.open ? (
        <VisitDetailsSheetContent
          key={`${props.prompt.isFinish}-${props.prompt.minDarts}-${props.prompt.askDarts}-${props.prompt.askAttempts}`}
          prompt={props.prompt}
          onCancel={props.onCancel}
          onConfirm={props.onConfirm}
        />
      ) : null}
    </Modal>
  )
}

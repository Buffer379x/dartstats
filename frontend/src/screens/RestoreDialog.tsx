import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../api/endpoints'
import type { BackupInfo } from '../api/types'
import { restoreBackup } from '../app/restore'
import { errorText, fmtDateTime } from '../ui/format'
import { Modal } from '../ui/Modal'
import { usePasswordConfirm } from '../ui/PasswordConfirm'
import { Button, Field, LoadingState, Notice, TextInput } from '../ui/primitives'

/** Replaces all data. The code from the webspace shows that it is not just somebody at an open device. */
export function RestoreDialog({ backup, file, onClose }: { backup: BackupInfo; file: string; onClose: () => void }) {
  const { t } = useTranslation()
  const { withPasswordConfirm } = usePasswordConfirm()
  const [code, setCode] = useState('')
  const [stage, setStage] = useState<'form' | 'busy' | 'slow'>('form')
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!code.trim()) return
    setError(null)
    setStage('busy')
    try {
      // Nobody is signed in any more after that, and what this page knows is out of date.
      if (await restoreBackup(() => withPasswordConfirm(() => api.admin.restoreBackup(backup.name, code)))) window.location.reload()
      else setStage('slow')
    } catch (err) {
      setError(errorText(err))
      setStage('form')
    }
  }

  return (
    <Modal open title={t('restore.title')} onClose={() => (stage === 'busy' ? undefined : onClose())}>
      {stage === 'busy' ? (
        <div className="stack">
          <LoadingState label={t('restore.busy')} />
          <p className="muted">{t('restore.busyHint')}</p>
        </div>
      ) : stage === 'slow' ? (
        <p>{t('restore.slow')}</p>
      ) : (
        <form className="stack" onSubmit={(e) => void submit(e)}>
          <p>{t('restore.desc', { date: fmtDateTime(backup.createdAt) })}</p>
          <p className="muted">{t('restore.safety')}</p>
          <Notice>
            <span>
              {t('restore.where')} <code className="restore-file">{file}</code>
            </span>
          </Notice>
          <Field label={t('restore.code')} htmlFor="restore-code" error={error}>
            <TextInput
              id="restore-code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={40}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="danger" size="lg" full disabled={!code.trim()}>
            {t('restore.start')}
          </Button>
        </form>
      )}
    </Modal>
  )
}

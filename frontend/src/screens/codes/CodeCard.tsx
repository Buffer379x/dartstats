import { useTranslation } from 'react-i18next'
import { fmtDateTime } from '../../ui/format'
import { IconCopy } from '../../ui/icons'
import { Button } from '../../ui/primitives'
import { QrCode } from '../../ui/QrCode'
import { useToast } from '../../ui/Toast'
import { spaced } from './code'
import './Codes.css'

/** A code to scan, to read out and to send. */
export function CodeCard({ code, url, expiresAt, hint }: { code: string; url: string; expiresAt: string; hint: string }) {
  const { t } = useTranslation()
  const toast = useToast()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast.show(t('common.copied'), 'primary')
    } catch {
      toast.show(url)
    }
  }
  return (
    <div className="code-card">
      <QrCode text={url} label={t('codes.qrLabel')} />
      <div className="stack">
        <p className="code-text fig" data-testid="code" aria-label={code.split('').join(' ')}>{spaced(code)}</p>
        <p>{hint}</p>
        <p className="small muted">{t('auth.linkExpires', { date: fmtDateTime(expiresAt) })}</p>
        <Button onClick={() => void copy()}>
          <IconCopy size={18} />
          {t('codes.copyLink')}
        </Button>
      </div>
    </div>
  )
}

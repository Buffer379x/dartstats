import { useTranslation } from 'react-i18next'
import type { CreatedLink } from '../api/types'
import { fmtDateTime } from './format'
import { IconCopy } from './icons'
import { Modal } from './Modal'
import { Button, TextInput } from './primitives'
import { useToast } from './Toast'

/** A link that the server shows only once. */
export function LinkDialog({
  link,
  title,
  description,
  onClose,
}: {
  link: CreatedLink | null
  title: string
  description: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast.show(t('common.copied'), 'primary')
    } catch {
      toast.show(url)
    }
  }

  return (
    <Modal open={link !== null} title={title} onClose={onClose}>
      {link ? (
        <div className="stack">
          <p className="muted">{description}</p>
          <TextInput readOnly aria-label={title} value={link.url} onFocus={(e) => e.currentTarget.select()} />
          <Button variant="primary" size="lg" full onClick={() => void copy(link.url)}>
            <IconCopy size={20} />
            {t('common.copy')}
          </Button>
          <p className="small muted">{t('auth.linkExpires', { date: fmtDateTime(link.expiresAt) })}</p>
        </div>
      ) : null}
    </Modal>
  )
}

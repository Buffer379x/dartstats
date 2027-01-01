import { useTranslation } from 'react-i18next'
import type { Lobby } from '../../api/types'
import { errorText } from '../../ui/format'
import { Modal } from '../../ui/Modal'
import { Button, ErrorState, LoadingState } from '../../ui/primitives'
import { CodeCard } from './CodeCard'

/** Friends with an account put themselves into the line-up. */
export function InviteDialog({ open, lobby, error, onRetry, onClose }: {
  open: boolean
  lobby: Lobby | undefined
  error: unknown
  onRetry: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal open={open} title={t('codes.inviteTitle')} onClose={onClose}>
      {lobby ? (
        <div className="stack">
          <CodeCard code={lobby.code} url={lobby.url} expiresAt={lobby.expiresAt} hint={t('codes.inviteHint')} />
          <p className="small muted code-joined" role="status">
            {lobby.players.length > 0
              ? t('codes.joined', { names: lobby.players.map((p) => p.name).join(', ') })
              : t('codes.nobodyYet')}
          </p>
          <Button variant="primary" size="lg" full onClick={onClose}>
            {t('codes.done')}
          </Button>
        </div>
      ) : error ? (
        <ErrorState message={errorText(error)} onRetry={onRetry} />
      ) : (
        <LoadingState />
      )}
    </Modal>
  )
}

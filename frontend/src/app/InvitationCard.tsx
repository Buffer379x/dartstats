import { useTranslation } from 'react-i18next'
import { IconClose } from '../ui/icons'
import { formatConfigSummary } from '../ui/matchHelpers'
import { Button } from '../ui/primitives'
import { putOffInvitation, useAnswerInvitation, useInvitations } from './invitations'

/** Somebody waits with a match. Said on every screen, above it, so that nothing below moves. */
export function InvitationCard({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation()
  const { open } = useInvitations(enabled)
  const answer = useAnswerInvitation()
  const invitation = open[0]
  return (
    <div className="invitation-place" role="status">
      {invitation ? (
        <div className="invitation">
          <div className="invitation-text">
            <span className="strong">{t('invite.by', { name: invitation.invitedBy })}</span>
            <span className="small muted">{formatConfigSummary(invitation.config)}</span>
          </div>
          <Button variant="ghost" iconOnly aria-label={t('invite.later')} onClick={() => putOffInvitation(invitation.id)}>
            <IconClose size={20} />
          </Button>
          <div className="invitation-answers">
            <Button variant="primary" disabled={answer.isPending} onClick={() => answer.mutate({ id: invitation.id, yes: true })}>
              {t('invite.accept')}
            </Button>
            <Button disabled={answer.isPending} onClick={() => answer.mutate({ id: invitation.id, yes: false })}>
              {t('invite.decline')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

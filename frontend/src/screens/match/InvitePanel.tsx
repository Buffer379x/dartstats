import { useTranslation } from 'react-i18next'
import type { Consent, MatchMeta } from '../../api/types'
import { Button } from '../../ui/primitives'

/** The match is set up, but not everybody has said yet that they are there. */
export function InvitePanel({
  meta,
  invited,
  mayWithdraw,
  busy,
  onAnswer,
  onWithdraw,
}: {
  meta: MatchMeta
  /** Whoever looks at it has not answered yet. */
  invited: boolean
  mayWithdraw: boolean
  busy: boolean
  onAnswer: (consent: Exclude<Consent, 'pending'>) => void
  onWithdraw: () => void
}) {
  const { t } = useTranslation()
  if (invited) {
    return (
      <div className="turn-wait invite">
        <p className="turn-wait-title" role="status">
          {t('invite.by', { name: meta.controllerName ?? '' })}
        </p>
        <p className="small muted">{t('invite.counts')}</p>
        <div className="invite-answers">
          <Button variant="primary" size="lg" disabled={busy} onClick={() => onAnswer('accepted')}>
            {t('invite.accept')}
          </Button>
          <Button size="lg" disabled={busy} onClick={() => onAnswer('declined')}>
            {t('invite.decline')}
          </Button>
        </div>
      </div>
    )
  }
  const people = meta.sides.flatMap((side) => side.members).filter((m) => m.type === 'user')
  const missing = people.filter((m) => m.consent === 'pending')
  return (
    <div className="turn-wait invite">
      <p className="turn-wait-title" role="status">
        {t('invite.waitingFor', { names: missing.map((m) => m.name).join(', ') })}
      </p>
      <p className="small muted">{t('invite.hint')}</p>
      {people.length > 2 ? (
        <ul className="invite-people small">
          {people.map((m) => (
            <li key={m.id}>
              <span className="truncate">{m.name}</span>
              <span className={m.consent === 'pending' ? 'muted' : 'tag-green'}>{t(m.consent === 'pending' ? 'invite.open' : 'invite.there')}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {mayWithdraw ? (
        <Button variant="ghost" disabled={busy} onClick={onWithdraw}>
          {t('invite.withdraw')}
        </Button>
      ) : null}
    </div>
  )
}

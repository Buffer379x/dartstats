import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Fixture, Tournament } from '../../api/types'
import { Modal } from '../../ui/Modal'
import { Button, Section, Toggle } from '../../ui/primitives'
import { IconShuffle } from '../../ui/icons'
import { sideName } from './rounds'

/** What is left to settle before a fixture is played: who starts. Or who goes on without playing. */
export function FixtureDialog({ tournament, fixture, offline, busy, canBeRemote, onStart, onWalkover, onClose }: {
  tournament: Tournament
  fixture: Fixture
  offline: boolean
  busy: boolean
  /** Both sides can sign in on a device of their own. */
  canBeRemote: boolean
  onStart: (starter: 0 | 1, remote: boolean) => void
  onWalkover: (winner: 0 | 1 | null) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [deciding, setDeciding] = useState(false)
  const [remote, setRemote] = useState(false)
  const names = ([0, 1] as const).map((side) => sideName(tournament, fixture, side))
  const title = names.join(' – ')

  return (
    <Modal open title={title} onClose={onClose}>
      {fixture.walkover ? (
        <div className="stack">
          <Button size="lg" full disabled={busy || offline} onClick={() => onWalkover(null)}>
            {t('tournament.walkoverUndo')}
          </Button>
        </div>
      ) : deciding ? (
        <div className="stack">
          {names.map((name, side) => (
            <Button key={side} size="lg" full className="fixture-choice" disabled={busy || offline} onClick={() => onWalkover(side as 0 | 1)}>
              {t(tournament.kind === 'knockout' ? 'tournament.walkoverFor' : 'tournament.walkoverWin', { name })}
            </Button>
          ))}
        </div>
      ) : (
        <div className="stack">
          <Section title={t('tournament.whoStarts')}>
            <div className="stack">
              {names.map((name, side) => (
                <Button key={side} size="lg" full className="fixture-choice" disabled={busy} onClick={() => onStart(side as 0 | 1, remote)}>
                  {name}
                </Button>
              ))}
              <Button size="lg" full disabled={busy} onClick={() => onStart(Math.random() < 0.5 ? 0 : 1, remote)}>
                <IconShuffle size={20} />
                {t('tournament.draw')}
              </Button>
            </div>
          </Section>
          {canBeRemote && !offline ? (
            <div>
              <Toggle id="fixture-remote" label={t('newMatch.remote')} checked={remote} onChange={setRemote} />
              <p className="small muted">{t('newMatch.remoteHint')}</p>
            </div>
          ) : null}
          {tournament.canManage && !offline ? (
            <Button variant="ghost" full onClick={() => setDeciding(true)}>
              {t('tournament.walkoverTitle')}
            </Button>
          ) : null}
        </div>
      )}
    </Modal>
  )
}

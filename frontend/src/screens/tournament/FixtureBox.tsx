import { useTranslation } from 'react-i18next'
import type { Fixture, Tournament } from '../../api/types'
import { Tag } from '../../ui/primitives'
import { isReady, sideName } from './rounds'

/** Two names and a result. What can be opened or played lies on a surface. */
export function FixtureBox({ tournament, fixture, onSelect }: {
  tournament: Tournament
  fixture: Fixture
  /** Missing where there is nothing to do or to see. */
  onSelect?: () => void
}) {
  const { t } = useTranslation()
  const live = fixture.match?.status === 'live'
  const content = (
    <>
      {([0, 1] as const).map((side) => (
        <span key={side} className={`fixture-side ${fixture.winner === side ? 'fixture-winner' : ''} ${fixture.entrants[side] === null ? 'muted' : ''}`}>
          <span className="truncate">{sideName(tournament, fixture, side)}</span>
          {fixture.score ? (
            <span className="fig">{fixture.score[side]}</span>
          ) : fixture.walkover && fixture.winner === side ? (
            <span className="small">{t('tournament.walkover')}</span>
          ) : null}
        </span>
      ))}
      {live ? <Tag tone="green">{t('tournament.live')}</Tag> : null}
    </>
  )
  const className = `fixture ${fixture.winner !== null ? 'fixture-decided' : ''} ${isReady(fixture) ? 'fixture-ready' : ''}`
  return onSelect ? (
    <button type="button" className={className} onClick={onSelect}>{content}</button>
  ) : (
    <div className={className}>{content}</div>
  )
}

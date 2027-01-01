import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import type { TournamentSummary } from '../api/types'
import { useMe, useSession } from '../app/session'
import { errorText, fmtDay } from '../ui/format'
import { IconChevronRight } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { formatModeShort } from '../ui/matchHelpers'
import { PageHeader } from '../ui/PageHeader'
import { Button, EmptyState, ErrorState, LoadingState, OfflineBanner, Section } from '../ui/primitives'
import { entrantName } from './tournament/rounds'
import './tournament/Tournament.css'

export function TournamentsScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const layout = useLayout()
  const me = useMe()
  const { state } = useSession()
  const offline = state.status === 'ready' && state.offline
  const query = useQuery({
    queryKey: ['tournaments', me.id],
    queryFn: ({ signal }) => api.tournaments(signal),
    enabled: !offline,
    staleTime: 0,
  })
  const list = query.data ?? []
  const create = (
    <Button variant="primary" disabled={offline} onClick={() => navigate('/tournaments/new')}>
      {t('tournament.new')}
    </Button>
  )

  return (
    <div className="page">
      <PageHeader title={t('tournament.title')} back={layout === 'phone' ? '/' : undefined}>{list.length > 0 ? create : null}</PageHeader>
      {offline ? <OfflineBanner message={t('tournament.needsConnection')} /> : null}
      {query.isLoading ? (
        <LoadingState />
      ) : query.isError && !query.data ? (
        <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
      ) : list.length === 0 ? (
        offline ? null : <EmptyState title={t('tournament.emptyTitle')} description={t('tournament.emptyDesc')} action={create} />
      ) : (
        <>
          {([false, true] as const).map((finished) => {
            const part = list.filter((item) => item.finished === finished)
            return part.length > 0 ? (
              <Section key={String(finished)} topic="games" title={t(finished ? 'tournament.ended' : 'tournament.running')}>
                <div className="list">
                  {part.map((item) => <TournamentRow key={item.id} tournament={item} onClick={() => navigate(`/tournaments/${item.id}`)} />)}
                </div>
              </Section>
            ) : null
          })}
        </>
      )}
    </div>
  )
}

export function TournamentRow({ tournament, onClick }: { tournament: TournamentSummary; onClick: () => void }) {
  const { t } = useTranslation()
  const { entrants, winner } = tournament
  const teams = entrants[0].members.length > 1
  return (
    <button type="button" className="list-row" onClick={onClick}>
      <span className="grow">
        <span className="strong truncate tournament-row-name">{tournament.name}</span>
        <span className="small muted">
          {[
            t(`tournament.${tournament.kind}`),
            ...(tournament.season === null ? [] : [t('tournament.season', { season: tournament.season })]),
            formatModeShort(tournament.config),
            t(teams ? 'tournament.teams' : 'tournament.entrants', { count: entrants.length }),
            fmtDay(tournament.createdAt),
          ].join(', ')}
        </span>
      </span>
      {winner !== null ? <span className="small strong truncate tournament-row-winner">{entrantName(tournament, winner)}</span> : null}
      <IconChevronRight size={18} className="list-chevron" />
    </button>
  )
}

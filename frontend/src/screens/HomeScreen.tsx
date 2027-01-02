import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import type { MatchListItem, Player } from '../api/types'
import { forgetPlayed, ghostsQuery } from '../app/ghosts'
import { isInvitation, liveMatchesQuery, useAnswerInvitation, useInvitations } from '../app/invitations'
import { useLastSetup } from '../app/lastSetup'
import { usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { GoalRow } from '../goals/GoalRow'
import { goalKey, useGoals } from '../goals/goals'
import { uploadPending } from '../match/background'
import { loadAllLocal, toListItem, unsyncedIds as unsyncedIdsOf } from '../match/localMatch'
import { GHOST_ID, knownBot } from '../match/bots'
import { ghostOf, ghostRules } from '../match/ghost'
import { startMatch } from '../match/startMatch'
import { TrendLineChart } from '../ui/Charts'
import { trendPoints } from './stats/periods'
import { errorText, fmtDay, fmtDec, fmtInt, fmtPct } from '../ui/format'
import { IconDart, IconPlay, IconTraining, IconTrophy } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { formatModeShort, mergeMatchLists, sideDisplayName } from '../ui/matchHelpers'
import { formatPlace } from '../ui/modes'
import { Block, Button, ErrorState, Figure, LoadingState, Notice, OfflineBanner, Section } from '../ui/primitives'
import { PageHeader } from '../ui/PageHeader'
import { useToast } from '../ui/Toast'
import { SharedBoardNotice } from './codes/ShareBoardDialog'
import { useSharedBoard } from './codes/useSharedBoard'
import { MatchRow } from './MatchRow'
import { TournamentRow } from './TournamentsScreen'
import { useWaited } from '../ui/useWaited'
import './HomeScreen.css'

const RUNNING_SHOWN = 3

function thirtyDaysAgoIso(): string {
  const d = new Date()
  d.setDate(d.getDate() - 30)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

export function HomeScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const layout = useLayout()
  const navigate = useNavigate()
  const queries = useQueryClient()
  const toast = useToast()
  const offline = state.status === 'ready' && state.offline

  const [syncing, setSyncing] = useState(false)
  const [showAllRunning, setShowAllRunning] = useState(false)
  const [quickBusy, setQuickBusy] = useState(false)

  const lastQuery = useLastSetup()
  const lastSetup = lastQuery.data ?? null
  const from30d = useMemo(() => thirtyDaysAgoIso(), [])

  const localQuery = useQuery({
    queryKey: ['local-matches'],
    queryFn: loadAllLocal,
    networkMode: 'always',
  })

  const liveServerQuery = useQuery({ ...liveMatchesQuery, enabled: !offline })
  const invitations = useInvitations(!offline)
  const answerInvitation = useAnswerInvitation()

  const recentServerQuery = useQuery({
    queryKey: ['matches', 'recent'],
    queryFn: ({ signal }) => api.matches({ status: 'finished' }, signal),
    enabled: !offline,
  })

  const statsQuery = useQuery({
    queryKey: ['stats', me.playerId, '30d'],
    queryFn: ({ signal }) => api.stats(me.playerId, { from: from30d }, signal),
    enabled: !offline,
  })

  const claimsQuery = useQuery({
    queryKey: ['claims'],
    queryFn: () => api.claims(),
    enabled: !offline,
  })

  const tournamentsQuery = useQuery({
    queryKey: ['tournaments', me.id],
    queryFn: ({ signal }) => api.tournaments(signal),
    enabled: !offline,
  })
  const runningTournaments = (tournamentsQuery.data ?? []).filter((item) => !item.finished).slice(0, RUNNING_SHOWN)

  const goals = useGoals(!offline)

  const playersQuery = usePlayers()

  const consentMutation = useMutation({
    mutationFn: ({ id, consent }: { id: string; consent: 'accepted' | 'declined' }) =>
      api.setParticipation(id, consent),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['matches'] })
      void queries.invalidateQueries({ queryKey: ['stats'] })
      forgetPlayed(queries)
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const claimMutation = useMutation({
    mutationFn: ({ id, approve }: { id: number; approve: boolean }) =>
      approve ? api.approveClaim(id) : api.rejectClaim(id),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['claims'] })
      void queries.invalidateQueries({ queryKey: ['players'] })
      void queries.invalidateQueries({ queryKey: ['stats'] })
      forgetPlayed(queries)
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const localMatches = useMemo(() => localQuery.data ?? [], [localQuery.data])
  const unsyncedIds = useMemo(() => unsyncedIdsOf(localMatches), [localMatches])

  // Merged before anything is filtered, so that one match never shows up as running and finished.
  const allMatches = useMemo(
    () => mergeMatchLists(
      localMatches.map(toListItem),
      [...(liveServerQuery.data?.data ?? []), ...(recentServerQuery.data?.data ?? [])],
      unsyncedIds,
    ),
    [localMatches, liveServerQuery.data, recentServerQuery.data, unsyncedIds],
  )
  const runningMatches = useMemo(() => allMatches.filter((m) => m.status === 'live' && !isInvitation(m)), [allMatches])
  const recentMatches = useMemo(() => allMatches.filter((m) => m.status === 'finished').slice(0, 6), [allMatches])

  const pendingConsents = useMemo(
    () =>
      [...(liveServerQuery.data?.data ?? []), ...(recentServerQuery.data?.data ?? [])].filter(
        (m) => m.myConsent === 'pending' && !m.waiting,
      ),
    [liveServerQuery.data, recentServerQuery.data],
  )

  const pendingClaims = useMemo(
    () => (claimsQuery.data ?? []).filter((c) => c.canDecide),
    [claimsQuery.data],
  )

  const resolvedLastSetup = useMemo(() => {
    if (!lastSetup || !playersQuery.data) return null
    const byId = new Map<string, Player>(playersQuery.data.map((p) => [p.id, p]))
    const sides = lastSetup.sides.map((s) => ({
      name: s.name,
      players: s.playerIds.map((id) => knownBot(id) ?? byId.get(id)).filter((p): p is Player => p !== undefined && !p.archived),
    }))
    if (sides.length === 0 || sides.some((s) => s.players.length === 0)) return null
    return { config: lastSetup.config, sides }
  }, [lastSetup, playersQuery.data])

  const handleSync = async () => {
    setSyncing(true)
    try {
      await uploadPending()
      await queries.invalidateQueries({ queryKey: ['local-matches'] })
      await queries.invalidateQueries({ queryKey: ['matches'] })
      for (const key of ['ghosts', 'ghost-legs', 'last-setup']) void queries.invalidateQueries({ queryKey: [key] })
      void queries.invalidateQueries({ queryKey: ['stats'] })
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setSyncing(false)
    }
  }

  const handleQuickStart = async () => {
    // Played from home the last time, which takes a connection and two accounts. It must not become another kind of match unasked.
    const accounts = resolvedLastSetup?.sides.flatMap((s) => s.players).filter((p) => p.type === 'user').length ?? 0
    if (!resolvedLastSetup || (lastSetup?.remote && (offline || accounts < 2))) {
      navigate('/play')
      return
    }
    setQuickBusy(true)
    try {
      const { config, sides } = resolvedLastSetup
      const withGhost = sides.some((s) => s.players.some((p) => p.id === GHOST_ID))
      const before = lastSetup?.ghost
      const now = withGhost ? ghostOf(ghostRules(await queries.fetchQuery(ghostsQuery), config), before?.kind ?? 'random') : null
      const ghost = now && before?.kind === 'chosen' ? before : now
      // Its legs may have been deleted since. The setup says what is missing.
      if (withGhost && !ghost) return navigate('/play')
      const id = await startMatch({
        me,
        config,
        context: 'match',
        sides,
        ghost,
        remote: lastSetup?.remote === true,
      })
      navigate(`/match/${id}`)
    } catch (err) {
      toast.show(errorText(err), 'danger')
      navigate('/play')
    } finally {
      setQuickBusy(false)
    }
  }

  const stats = statsQuery.data
  const [current, ...otherRunning] = runningMatches
  const hasAnyMatches = runningMatches.length > 0 || recentMatches.length > 0
  const initialLoading = localQuery.isLoading && recentServerQuery.isLoading && !offline
  // What comes in late would push everything below it away from under the finger. On a phone that
  // goes for the second column too, so both wait for whatever the first one may still show.
  const waited = useWaited()
  const board = useSharedBoard(!offline)
  const arriving = board.isLoading || localQuery.isLoading || liveServerQuery.isLoading || recentServerQuery.isLoading
    || tournamentsQuery.isLoading || claimsQuery.isLoading || lastQuery.isLoading || (lastSetup !== null && playersQuery.isLoading)
  const open = (m: MatchListItem) => navigate(m.status === 'live' ? `/match/${m.id}` : `/history?match=${m.id}`)

  return (
    <div className="page">
      <PageHeader title={layout === 'phone' ? t('common.appName') : t('nav.home')} />

      {offline ? <OfflineBanner /> : null}

      {unsyncedIds.size > 0 && !offline ? (
        <Notice>
          <span>{t('home.unsynced', { count: unsyncedIds.size })}</span>
          <Button size="sm" disabled={syncing} onClick={handleSync}>
            {syncing ? t('home.syncing') : t('home.syncNow')}
          </Button>
        </Notice>
      ) : null}
      {offline ? null : <SharedBoardNotice />}

      <div className="home" style={arriving && !waited ? { visibility: 'hidden' } : undefined}>
        <div className="home-column">
          {current ? <RunningMatch match={current} onResume={() => open(current)} /> : null}

          <div className="home-start">
            <button type="button" className={`home-tile home-tile-new ${current ? '' : 'home-tile-main'}`} onClick={() => navigate('/play')}>
              <IconDart size={24} />
              {t('home.newMatch')}
            </button>
            <button type="button" className="home-tile" onClick={() => navigate('/training')}>
              <IconTraining size={24} />
              {t('nav.training')}
            </button>
            <button type="button" className="home-tile" onClick={() => navigate('/tournaments')}>
              <IconTrophy size={24} />
              {t('nav.tournaments')}
            </button>
            {resolvedLastSetup ? (
              <button type="button" className="home-last" disabled={quickBusy} onClick={handleQuickStart}>
                <span className="grow">
                  <span className="strong">{t('home.quickStartLast')}</span>
                  <span className="small muted truncate">
                    {resolvedLastSetup.sides.map((s) => s.name || s.players.map((p) => p.name).join(' & ')).join(' – ')}
                    {`, ${formatModeShort(resolvedLastSetup.config)}`}
                  </span>
                </span>
                <IconPlay size={22} />
              </button>
            ) : null}
          </div>

          {runningTournaments.length > 0 ? (
            <Section title={t('tournament.running')} topic="games">
              <div className="list">
                {runningTournaments.map((item) => (
                  <TournamentRow key={item.id} tournament={item} onClick={() => navigate(`/tournaments/${item.id}`)} />
                ))}
              </div>
            </Section>
          ) : null}

          {invitations.putOff.length > 0 || pendingConsents.length > 0 || pendingClaims.length > 0 ? (
            <Section title={t('home.pendingActions')}>
              <Block className="block-rows">
                {invitations.putOff.map((m) => (
                  <Request
                    key={m.id}
                    text={t('invite.by', { name: m.invitedBy })}
                    sub={formatModeShort(m.config)}
                    yes={t('invite.accept')}
                    no={t('invite.decline')}
                    busy={answerInvitation.isPending}
                    onAnswer={(yes) => answerInvitation.mutate({ id: m.id, yes })}
                  />
                ))}
                {pendingConsents.map((m) => (
                  <Request
                    key={m.id}
                    text={m.sides.map(sideDisplayName).join(' – ')}
                    sub={`${formatModeShort(m.config)}, ${fmtDay(m.startedAt)}`}
                    yes={t('home.accept')}
                    no={t('home.decline')}
                    busy={consentMutation.isPending}
                    onAnswer={(yes) => consentMutation.mutate({ id: m.id, consent: yes ? 'accepted' : 'declined' })}
                  />
                ))}
                {pendingClaims.map((claim) => (
                  <Request
                    key={claim.id}
                    text={t('players.claimDescription', { user: claim.user.name, guest: claim.guest.name })}
                    yes={t('players.approve')}
                    no={t('players.reject')}
                    busy={claimMutation.isPending}
                    onAnswer={(approve) => claimMutation.mutate({ id: claim.id, approve })}
                  />
                ))}
              </Block>
            </Section>
          ) : null}

          {otherRunning.length > 0 ? (
            <Section title={t('home.otherRunning')}>
              <div className="list">
                {(showAllRunning ? otherRunning : otherRunning.slice(0, RUNNING_SHOWN)).map((m) => (
                  <MatchRow key={m.id} match={m} unsynced={unsyncedIds.has(m.id)} onClick={() => open(m)} />
                ))}
              </div>
              {otherRunning.length > RUNNING_SHOWN ? (
                <Button size="sm" onClick={() => setShowAllRunning((all) => !all)}>
                  {showAllRunning ? t('common.showLess') : t('common.showAll', { total: otherRunning.length })}
                </Button>
              ) : null}
            </Section>
          ) : null}
        </div>

        <div className="home-column">
          {offline || goals.length === 0 ? null : (
            <Section
              title={t('goals.title')}
              aside={
                <Link to="/achievements" className="section-link">
                  {t('goals.change')}
                </Link>
              }
            >
              <div className="home-goals">
                {goals.map((p) => <GoalRow key={goalKey(p.goal)} {...p} />)}
              </div>
            </Section>
          )}

          {offline ? null : statsQuery.isLoading ? (
            <LoadingState />
          ) : statsQuery.isError ? (
            <ErrorState message={errorText(statsQuery.error)} onRetry={() => void statsQuery.refetch()} />
          ) : stats && (stats.x01.visits > 0 || stats.cricket.visits > 0) ? (
            <Section
              title={t('home.last30Days')}
              topic="scoring"
              aside={
                <Link to="/stats" className="section-link">
                  {t('nav.stats')}
                </Link>
              }
            >
              {stats.x01.visits > 0 ? <div className="home-average">
                <Figure size="lg" label={t('stats.average')} value={fmtDec(stats.x01.average, 2)} />
                <TrendLineChart compact title={t('stats.trendTitle')} series={[{ name: me.name, points: trendPoints(stats.trend, 'average', 'day') }]} />
              </div> : null}
              <div className="home-figures">
                {stats.x01.visits > 0 ? (
                  <>
                    <Figure label={t('stats.first9')} value={fmtDec(stats.x01.first9, 1)} />
                    <Figure label={t('stats.checkoutRate')} value={fmtPct(stats.checkout.rate, 0)} />
                  </>
                ) : (
                  <Figure label={t('stats.cricketMpr')} value={fmtDec(stats.cricket.marksPerRound, 2)} />
                )}
                <Figure label={t('home.wins')} value={`${fmtInt(stats.matches.won)}/${fmtInt(stats.matches.played)}`} />
              </div>
            </Section>
          ) : null}

          <Section
            title={t('home.recentMatches')}
            topic="games"
            aside={
              hasAnyMatches ? (
                <Link to="/history" className="section-link">
                  {t('nav.history')}
                </Link>
              ) : null
            }
          >
            {initialLoading ? (
              <LoadingState />
            ) : recentServerQuery.isError && recentMatches.length === 0 ? (
              <ErrorState message={errorText(recentServerQuery.error)} onRetry={() => void recentServerQuery.refetch()} />
            ) : recentMatches.length === 0 ? (
              <p className="muted">{t('home.noFinished')}</p>
            ) : (
              <div className="list">
                {recentMatches.map((m) => (
                  <MatchRow key={m.id} match={m} unsynced={unsyncedIds.has(m.id)} onClick={() => open(m)} />
                ))}
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  )
}

/** The match that was left: how it stands, and the way back into it. */
function RunningMatch({ match, onResume }: { match: MatchListItem; onResume: () => void }) {
  const { t } = useTranslation()
  const sets = match.config.format.sets > 1
  return (
    <Section className="running" title={t('home.running')} topic="games" aside={<span className="small muted">{`${formatModeShort(match.config)}, ${match.waiting ? t('invite.waiting') : fmtDay(match.startedAt)}`}</span>}>
        <div className={match.sides.length > 2 ? 'running-many' : 'running-sides'}>
          {match.sides.map((side, i) => (
            <div key={i} className="running-side">
              <span className="truncate strong">{sideDisplayName(side)}</span>
              <span className="running-score fig">{side.points}</span>
              <span className="small muted">
                {sets ? `${t('match.countSets', { count: side.setsWon })}, ` : ''}
                {match.config.format.places
                  ? side.place ? t('match.placeOf', { place: formatPlace(side.place) }) : ''
                  : t('match.countLegs', { count: side.legsWon })}
              </span>
            </div>
          ))}
        </div>
        <Button variant="primary" size="lg" full onClick={onResume}>
          {t('home.resume')}
        </Button>
    </Section>
  )
}

function Request({
  text,
  sub,
  yes,
  no,
  busy,
  onAnswer,
}: {
  text: string
  sub?: string
  yes: string
  no: string
  busy: boolean
  onAnswer: (yes: boolean) => void
}) {
  return (
    <div className="request">
      <span>
        {text}
        {sub ? <span className="small muted request-sub">{sub}</span> : null}
      </span>
      <div className="row">
        <Button size="sm" disabled={busy} onClick={() => onAnswer(true)}>
          {yes}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => onAnswer(false)}>
          {no}
        </Button>
      </div>
    </div>
  )
}

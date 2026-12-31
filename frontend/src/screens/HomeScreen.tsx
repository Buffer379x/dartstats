import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import type { MatchListItem, Player } from '../api/types'
import { usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { uploadPending } from '../match/background'
import { isUnsynced, loadAllLocal, toListItem } from '../match/localMatch'
import { startMatch } from '../match/startMatch'
import { errorText, fmtDate, fmtDec, fmtInt, fmtPct } from '../ui/format'
import { IconChevronRight, IconPlay, IconSync, IconTraining } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { formatConfigSummary, formatModeShort, mergeMatchLists, sideDisplayName } from '../ui/matchHelpers'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  StatTile,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { loadLastSetup } from './setupStorage'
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

  const lastSetup = useMemo(() => loadLastSetup(), [])
  const from30d = useMemo(() => thirtyDaysAgoIso(), [])

  const localQuery = useQuery({
    queryKey: ['local-matches'],
    queryFn: loadAllLocal,
    networkMode: 'always',
  })

  const liveServerQuery = useQuery({
    queryKey: ['matches', 'live'],
    queryFn: ({ signal }) => api.matches({ status: 'live' }, signal),
    enabled: !offline,
  })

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

  const playersQuery = usePlayers()

  const consentMutation = useMutation({
    mutationFn: ({ id, consent }: { id: string; consent: 'accepted' | 'declined' }) =>
      api.setParticipation(id, consent),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['matches'] })
      void queries.invalidateQueries({ queryKey: ['stats'] })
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
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const localMatches = useMemo(() => localQuery.data ?? [], [localQuery.data])
  const unsyncedIds = useMemo(() => new Set(localMatches.filter(isUnsynced).map((m) => m.id)), [localMatches])

  const localLiveItems = useMemo(
    () => localMatches.map(toListItem).filter((m) => m.status === 'live'),
    [localMatches],
  )
  const localRecentItems = useMemo(() => localMatches.map(toListItem), [localMatches])

  const runningMatches = useMemo(
    () => {
      // A match that was only watched on this device may have ended since.
      const ended = new Set((recentServerQuery.data?.data ?? []).map((m) => m.id).filter((id) => !unsyncedIds.has(id)))
      return mergeMatchLists(localLiveItems.filter((m) => !ended.has(m.id)), liveServerQuery.data?.data ?? []).filter(
        (m) => m.status === 'live',
      )
    },
    [localLiveItems, liveServerQuery.data, recentServerQuery.data, unsyncedIds],
  )

  const recentMatches = useMemo(
    () => mergeMatchLists(localRecentItems, recentServerQuery.data?.data ?? [])
        .filter((m) => m.status === 'finished')
        .slice(0, 6),
    [localRecentItems, recentServerQuery.data],
  )

  const pendingConsents = useMemo(
    () =>
      [...(liveServerQuery.data?.data ?? []), ...(recentServerQuery.data?.data ?? [])].filter(
        (m) => m.myConsent === 'pending',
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
      players: s.playerIds.map((id) => byId.get(id)).filter((p): p is Player => p !== undefined && !p.archived),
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
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setSyncing(false)
    }
  }

  const handleQuickStart = async () => {
    if (!resolvedLastSetup) {
      navigate('/play')
      return
    }
    setQuickBusy(true)
    try {
      const id = await startMatch({
        me,
        config: resolvedLastSetup.config,
        context: 'match',
        sides: resolvedLastSetup.sides,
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
  const hasAnyMatches = runningMatches.length > 0 || recentMatches.length > 0
  const initialLoading = localQuery.isLoading && recentServerQuery.isLoading && !offline

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">{layout === 'phone' ? t('home.title') : t('home.dashboardTitle')}</h1>
      </div>

      {offline ? <OfflineBanner /> : null}

      {unsyncedIds.size > 0 ? (
        <div className="notice notice-primary" role="status">
          <IconSync size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="row-between" style={{ flex: 1, flexWrap: 'wrap' }}>
            <span>{t('home.unsynced', { count: unsyncedIds.size })}</span>
            {!offline ? (
              <Button variant="secondary" size="sm" disabled={syncing} onClick={handleSync}>
                {syncing ? t('home.syncing') : t('home.syncNow')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Running matches */}
      {runningMatches.length > 0 ? (
        <section className="stack-sm">
          <h2 className="section-title">{t('home.runningMatches')}</h2>
          <Card className="card-list">
            {(showAllRunning ? runningMatches : runningMatches.slice(0, RUNNING_SHOWN)).map((m) => (
              <MatchListRow
                key={m.id}
                match={m}
                unsynced={unsyncedIds.has(m.id)}
                actionLabel={t('home.resume')}
                onClick={() => navigate(`/match/${m.id}`)}
              />
            ))}
          </Card>
          {runningMatches.length > RUNNING_SHOWN ? (
            <Button variant="ghost" size="sm" onClick={() => setShowAllRunning((all) => !all)}>
              {showAllRunning ? t('common.showLess') : t('common.showAll', { total: runningMatches.length })}
            </Button>
          ) : null}
        </section>
      ) : null}

      {/* Quick Start + Pending requests */}
      <div className="home-hero-grid">
        <Card>
          <div className="stack">
            <h2 className="card-title">{t('home.quickStart')}</h2>
            {resolvedLastSetup ? (
              <div className="stack-sm">
                <p style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  {resolvedLastSetup.sides.map((s) => s.name || s.players.map((p) => p.name).join(' & ')).join(' vs. ')}
                </p>
                <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                  {formatConfigSummary(resolvedLastSetup.config)}
                </p>
                <div className="quick-actions" style={{ marginTop: 'var(--sp-1)' }}>
                  <Button variant="primary" disabled={quickBusy} onClick={handleQuickStart}>
                    <IconPlay size={18} />
                    {t('home.quickStartLast')}
                  </Button>
                  <Button variant="secondary" onClick={() => navigate('/play')}>
                    {t('home.newMatch')}
                  </Button>
                  <Button variant="secondary" onClick={() => navigate('/training')}>
                    <IconTraining size={18} />
                    {t('home.startTraining')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="quick-actions">
                <Button variant="primary" onClick={() => navigate('/play')}>
                  <IconPlay size={18} />
                  {t('home.newMatch')}
                </Button>
                <Button variant="secondary" onClick={() => navigate('/training')}>
                  <IconTraining size={18} />
                  {t('home.startTraining')}
                </Button>
              </div>
            )}
          </div>
        </Card>

        {pendingConsents.length > 0 || pendingClaims.length > 0 ? (
          <Card>
            <div className="stack">
              <h2 className="card-title">{t('home.pendingActions')}</h2>
              {pendingConsents.map((m) => (
                <div key={m.id} className="row-between" style={{ gap: 'var(--sp-2)', flexWrap: 'wrap' }}>
                  <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
                    <span className="truncate" style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                      {m.sides.map(sideDisplayName).join(' vs. ')}
                    </span>
                    <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                      {formatModeShort(m.config)} · {fmtDate(m.startedAt)}
                    </span>
                  </div>
                  <div className="row">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={consentMutation.isPending}
                      onClick={() => consentMutation.mutate({ id: m.id, consent: 'accepted' })}
                    >
                      {t('home.accept')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={consentMutation.isPending}
                      onClick={() => consentMutation.mutate({ id: m.id, consent: 'declined' })}
                    >
                      {t('home.decline')}
                    </Button>
                  </div>
                </div>
              ))}
              {pendingClaims.map((claim) => (
                <div key={claim.id} className="row-between" style={{ gap: 'var(--sp-2)', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 'var(--text-sm)' }}>
                    {t('players.claimDescription', { user: claim.user.name, guest: claim.guest.name })}
                  </span>
                  <div className="row">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={claimMutation.isPending}
                      onClick={() => claimMutation.mutate({ id: claim.id, approve: true })}
                    >
                      {t('players.approve')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={claimMutation.isPending}
                      onClick={() => claimMutation.mutate({ id: claim.id, approve: false })}
                    >
                      {t('players.reject')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ) : null}
      </div>

      {/* Last 30 days KPIs */}
      {!offline ? (
        <section className="stack-sm">
          <div className="row-between">
            <h2 className="section-title">{t('home.last30Days')}</h2>
            <Link to="/stats" style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
              {t('nav.stats')}
            </Link>
          </div>
          {statsQuery.isLoading ? (
            <LoadingState />
          ) : statsQuery.isError ? (
            <ErrorState message={errorText(statsQuery.error)} onRetry={() => void statsQuery.refetch()} />
          ) : stats ? (
            <div className="home-stats-grid">
              <StatTile label={t('stats.average')} value={fmtDec(stats.x01.average, 2)} highlight />
              <StatTile label={t('stats.first9')} value={fmtDec(stats.x01.first9, 2)} />
              <StatTile
                label={t('stats.checkoutRate')}
                value={fmtPct(stats.checkout.rate)}
                sub={
                  stats.checkout.relevantVisits > 0
                    ? t('stats.checkoutCoverage', {
                        recorded: stats.checkout.recordedVisits,
                        relevant: stats.checkout.relevantVisits,
                      })
                    : undefined
                }
              />
              <StatTile
                label={t('stats.matchesPlayed')}
                value={fmtInt(stats.matches.played)}
                sub={
                  stats.matches.played > 0
                    ? t('stats.matchesRecord', { won: stats.matches.won, lost: stats.matches.lost })
                    : undefined
                }
              />
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Recent matches or empty state */}
      <section className="stack-sm">
        <div className="row-between">
          <h2 className="section-title">{t('home.recentMatches')}</h2>
          <Link to="/history" style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
            {t('home.allHistory')}
          </Link>
        </div>

        {initialLoading ? (
          <LoadingState />
        ) : recentServerQuery.isError && localRecentItems.length === 0 ? (
          <ErrorState
            message={errorText(recentServerQuery.error)}
            onRetry={() => void recentServerQuery.refetch()}
          />
        ) : recentMatches.length === 0 && hasAnyMatches ? (
          <p className="muted">{t('home.noFinished')}</p>
        ) : !hasAnyMatches ? (
          <Card>
            <EmptyState
              title={t('home.emptyTitle')}
              description={t('home.emptyDesc')}
              action={
                <div className="row">
                  <Button variant="primary" onClick={() => navigate('/play')}>
                    {t('home.newMatch')}
                  </Button>
                  <Button variant="secondary" onClick={() => navigate('/training')}>
                    {t('home.startTraining')}
                  </Button>
                </div>
              }
            />
          </Card>
        ) : (
          <Card className="card-list">
            {recentMatches.map((m) => (
              <MatchListRow
                key={m.id}
                match={m}
                unsynced={unsyncedIds.has(m.id)}
                onClick={() => navigate(m.status === 'live' ? `/match/${m.id}` : `/history?match=${m.id}`)}
              />
            ))}
          </Card>
        )}
      </section>
    </div>
  )
}

function MatchListRow({
  match,
  unsynced,
  actionLabel,
  onClick,
}: {
  match: MatchListItem
  unsynced: boolean
  actionLabel?: string
  onClick: () => void
}) {
  const { t } = useTranslation()
  const title = match.sides.map(sideDisplayName).join(' vs. ')
  const scoreSummary =
    match.sides.length === 2
      ? match.config.format.sets > 1
        ? `${match.sides[0].setsWon}:${match.sides[1].setsWon}`
        : `${match.sides[0].legsWon}:${match.sides[1].legsWon}`
      : match.sides.length === 1
        ? `${match.sides[0].legsWon} ${t('match.legsShort')}`
        : `${match.sides.length} ${t('newMatch.participants')}`

  const statusTone =
    match.status === 'live' ? 'primary' : match.status === 'aborted' ? 'danger' : 'neutral'
  const statusText =
    match.status === 'live'
      ? t('history.statusLive')
      : match.status === 'aborted'
        ? t('history.statusAborted')
        : t('history.statusFinished')

  return (
    <button type="button" className="list-row" onClick={onClick}>
      <div className="match-row-main">
        <span className="match-row-players truncate">{title}</span>
        <span className="match-row-meta">
          <span>{formatModeShort(match.config)}</span>
          <span>·</span>
          <span>{fmtDate(match.startedAt)}</span>
          {actionLabel ? null : <Badge tone={statusTone}>{statusText}</Badge>}
          {unsynced ? <Badge tone="warning">{t('home.localOnly')}</Badge> : null}
        </span>
      </div>
      <div className="row">
        <span className="match-row-score">{scoreSummary}</span>
        {actionLabel ? (
          <Badge tone="primary">{actionLabel}</Badge>
        ) : (
          <IconChevronRight size={18} style={{ color: 'var(--text-muted)' }} />
        )}
      </div>
    </button>
  )
}

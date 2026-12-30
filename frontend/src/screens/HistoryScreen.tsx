import { useMemo, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { api, type MatchFilter } from '../api/endpoints'
import type { MatchDetail } from '../api/types'
import { usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { replay, summarize, type VisitRecord } from '../engine'
import { engineSides, eventsOf, loadAllLocal, toListItem } from '../match/localMatch'
import { dayEnd, dayStart } from '../ui/dates'
import { errorText, fmtDate, fmtDateTime, fmtDec, fmtInt, formatDartLabel } from '../ui/format'
import { IconChevronLeft, IconChevronRight, IconTrash } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { formatConfigSummary, formatModeShort, mergeMatchLists, sideDisplayName } from '../ui/matchHelpers'
import { Modal } from '../ui/Modal'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  OfflineBanner,
  SelectInput,
  TextInput,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import './MasterDetail.css'

export function HistoryScreen() {
  const { t } = useTranslation()
  const { state } = useSession()
  const layout = useLayout()
  const navigate = useNavigate()
  const toast = useToast()
  const queries = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const offline = state.status === 'ready' && state.offline

  const selectedId = searchParams.get('match')
  const [status, setStatus] = useState('')
  const [mode, setMode] = useState('')
  const [context, setContext] = useState('')
  const [opponent, setOpponent] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  const playersQuery = usePlayers()

  const filter = useMemo<Omit<MatchFilter, 'cursor'>>(() => {
    const f: Omit<MatchFilter, 'cursor'> = {}
    if (status) f.status = status
    if (mode) f.mode = mode
    if (context) f.context = context
    if (opponent) f.opponent = opponent
    if (from) f.from = dayStart(from)
    if (to) f.to = dayEnd(to)
    return f
  }, [status, mode, context, opponent, from, to])

  const localQuery = useQuery({
    queryKey: ['local-matches'],
    queryFn: loadAllLocal,
    networkMode: 'always',
  })

  const listQuery = useInfiniteQuery({
    queryKey: ['matches', 'history', filter],
    queryFn: ({ pageParam, signal }) => api.matches({ ...filter, cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: !offline,
  })

  const matches = useMemo(() => {
    const serverItems = listQuery.data?.pages.flatMap((p) => p.data) ?? []
    const localItems = (localQuery.data ?? [])
      .map(toListItem)
      .filter((m) => {
        if (status && m.status !== status) return false
        if (mode && m.config.mode !== mode) return false
        if (context && m.context !== context) return false
        if (opponent && !m.sides.some((s) => s.members.some((p) => p.playerId === opponent))) return false
        if (from && Date.parse(m.startedAt) < Date.parse(dayStart(from))) return false
        if (to && Date.parse(m.startedAt) > Date.parse(dayEnd(to))) return false
        return true
      })
    return mergeMatchLists(localItems, serverItems)
  }, [listQuery.data, localQuery.data, status, mode, context, opponent, from, to])

  const detailQuery = useQuery({
    queryKey: ['match-detail', selectedId],
    queryFn: () => api.match(selectedId!),
    enabled: Boolean(selectedId) && !offline,
  })

  // Matches on this device stay readable without a connection.
  const detail = useMemo<MatchDetail | null>(() => {
    if (detailQuery.data) return detailQuery.data
    const local = offline ? localQuery.data?.find((m) => m.id === selectedId) : undefined
    return local ? { ...local.meta, events: eventsOf(local) as MatchDetail['events'] } : null
  }, [detailQuery.data, localQuery.data, offline, selectedId])

  const participationMutation = useMutation({
    mutationFn: ({ id, consent }: { id: string; consent: 'accepted' | 'declined' }) =>
      api.setParticipation(id, consent),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['match-detail', selectedId] })
      void queries.invalidateQueries({ queryKey: ['matches'] })
      void queries.invalidateQueries({ queryKey: ['stats'] })
      toast.show(t('common.saved'), 'primary')
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteMatch(id),
    onSuccess: () => {
      setDeleteTarget(null)
      setSearchParams({})
      void queries.invalidateQueries({ queryKey: ['matches'] })
      void queries.invalidateQueries({ queryKey: ['stats'] })
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const selectMatch = (id: string | null) => {
    if (id) setSearchParams({ match: id })
    else setSearchParams({})
  }

  const showDetailOnly = layout === 'phone' && Boolean(selectedId)

  return (
    <div className="page">
      <div className="page-header">
        <div className="row">
          {showDetailOnly ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={t('common.back')}
              onClick={() => selectMatch(null)}
            >
              <IconChevronLeft size={20} />
            </Button>
          ) : null}
          <h1 className="page-title">{t('history.title')}</h1>
        </div>
        {layout === 'phone' && !showDetailOnly ? (
          <Button
            variant={Object.keys(filter).length > 0 ? 'primary' : 'secondary'}
            size="sm"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            {t('history.filters')}
          </Button>
        ) : null}
      </div>

      {offline ? <OfflineBanner /> : null}

      {!showDetailOnly && (layout !== 'phone' || filtersOpen) ? (
        <Card>
          <div className="stats-filter-row">
            <Field label={t('history.filterStatus')} htmlFor="hist-status">
              <SelectInput id="hist-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">{t('common.all')}</option>
                <option value="live">{t('history.statusLive')}</option>
                <option value="finished">{t('history.statusFinished')}</option>
                <option value="aborted">{t('history.statusAborted')}</option>
              </SelectInput>
            </Field>
            <Field label={t('stats.mode')} htmlFor="hist-mode">
              <SelectInput id="hist-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="">{t('common.all')}</option>
                <option value="x01">X01</option>
                <option value="cricket">Cricket</option>
              </SelectInput>
            </Field>
            <Field label={t('stats.context')} htmlFor="hist-context">
              <SelectInput id="hist-context" value={context} onChange={(e) => setContext(e.target.value)}>
                <option value="">{t('common.all')}</option>
                <option value="match">{t('stats.contextMatch')}</option>
                <option value="training">{t('stats.contextTraining')}</option>
              </SelectInput>
            </Field>
            <Field label={t('stats.opponent')} htmlFor="hist-opponent">
              <SelectInput id="hist-opponent" value={opponent} onChange={(e) => setOpponent(e.target.value)}>
                <option value="">{t('stats.allOpponents')}</option>
                {(playersQuery.data ?? [])
                  .filter((p) => !p.isMe)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </SelectInput>
            </Field>
            <Field label={t('stats.from')} htmlFor="hist-from">
              <TextInput id="hist-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label={t('stats.to')} htmlFor="hist-to">
              <TextInput id="hist-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
        </Card>
      ) : null}

      <div className={layout === 'phone' ? 'stack' : 'master-detail'}>
        {!showDetailOnly ? (
          <div className="master-pane">
            {listQuery.isLoading && matches.length === 0 ? (
              <LoadingState />
            ) : listQuery.isError && matches.length === 0 ? (
              <ErrorState message={errorText(listQuery.error)} onRetry={() => void listQuery.refetch()} />
            ) : matches.length === 0 ? (
              <Card>
                <EmptyState title={t('history.emptyTitle')} description={t('history.emptyDesc')} />
              </Card>
            ) : (
              <>
                <Card className="card-list">
                  {matches.map((m) => {
                    const score =
                      m.sides.length === 2
                        ? m.config.format.sets > 1
                          ? `${m.sides[0].setsWon}:${m.sides[1].setsWon}`
                          : `${m.sides[0].legsWon}:${m.sides[1].legsWon}`
                        : `${m.sides[0]?.legsWon ?? 0} ${t('match.legsShort')}`
                    const tone =
                      m.status === 'live' ? 'primary' : m.status === 'aborted' ? 'danger' : 'neutral'
                    const label =
                      m.status === 'live'
                        ? t('history.statusLive')
                        : m.status === 'aborted'
                          ? t('history.statusAborted')
                          : t('history.statusFinished')
                    return (
                      <button
                        key={m.id}
                        type="button"
                        className={`list-row ${selectedId === m.id ? 'selected' : ''}`}
                        onClick={() => selectMatch(m.id)}
                      >
                        <div className="match-row-main">
                          <span className="match-row-players truncate">
                            {m.sides.map(sideDisplayName).join(' vs. ')}
                          </span>
                          <span className="match-row-meta">
                            <span>{formatModeShort(m.config)}</span>
                            <span>·</span>
                            <span>{fmtDate(m.startedAt)}</span>
                            <Badge tone={tone}>{label}</Badge>
                            {m.myConsent === 'pending' ? (
                              <Badge tone="warning">{t('home.pendingConsents')}</Badge>
                            ) : null}
                          </span>
                        </div>
                        <div className="row">
                          <span className="match-row-score">{score}</span>
                          <IconChevronRight size={18} style={{ color: 'var(--text-muted)' }} />
                        </div>
                      </button>
                    )
                  })}
                </Card>

                {listQuery.hasNextPage ? (
                  <Button
                    variant="secondary"
                    full
                    disabled={listQuery.isFetchingNextPage}
                    onClick={() => void listQuery.fetchNextPage()}
                  >
                    {t('common.loadMore')}
                  </Button>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {layout !== 'phone' || showDetailOnly ? (
          <div className="detail-pane">
            {!selectedId ? (
              <Card>
                <EmptyState title={t('history.selectMatch')} />
              </Card>
            ) : detailQuery.isLoading ? (
              <Card>
                <LoadingState />
              </Card>
            ) : detailQuery.isError ? (
              <Card>
                <ErrorState
                  message={errorText(detailQuery.error)}
                  onRetry={() => void detailQuery.refetch()}
                />
              </Card>
            ) : detail ? (
              <MatchHistoryDetail
                detail={detail}
                offline={offline}
                onOpenLive={() => navigate(`/match/${detail.id}`)}
                onConsent={(consent) =>
                  participationMutation.mutate({ id: detail.id, consent })
                }
                onDelete={() => setDeleteTarget(detail.id)}
                consentBusy={participationMutation.isPending}
              />
            ) : (
              <Card>
                <EmptyState title={t('errors.offline')} />
              </Card>
            )}
          </div>
        ) : null}
      </div>

      <Modal
        open={deleteTarget !== null}
        title={t('history.deleteConfirmTitle')}
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget)
              }}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="muted">{t('history.deleteConfirmDesc')}</p>
      </Modal>
    </div>
  )
}

function MatchHistoryDetail({
  detail,
  offline,
  onOpenLive,
  onConsent,
  onDelete,
  consentBusy,
}: {
  detail: MatchDetail
  offline: boolean
  onOpenLive: () => void
  onConsent: (consent: 'accepted' | 'declined') => void
  onDelete: () => void
  consentBusy: boolean
}) {
  const { t } = useTranslation()
  const me = useMe()
  const state = useMemo(
    () => replay(detail.config, engineSides(detail), detail.events),
    [detail],
  )
  const participants = useMemo(
    () => detail.sides.flatMap((s, sideIdx) => s.members.map((m) => ({ ...m, sideIdx }))),
    [detail.sides],
  )
  const summaries = useMemo(
    () => summarize(state, participants.map((p) => p.id)),
    [state, participants],
  )
  const names = useMemo(() => new Map(participants.map((p) => [p.id, p.name])), [participants])

  const myParticipant = offline ? undefined : participants.find((p) => p.playerId === me.playerId)

  const legsGrouped = useMemo(() => {
    const groups = new Map<string, { set: number; leg: number; visits: VisitRecord[] }>()
    for (const v of state.visits) {
      const key = `${v.set}-${v.leg}`
      const existing = groups.get(key)
      if (existing) existing.visits.push(v)
      else groups.set(key, { set: v.set, leg: v.leg, visits: [v] })
    }
    return [...groups.values()]
  }, [state.visits])

  const isX01 = detail.config.mode === 'x01'

  return (
    <div className="stack">
      <Card>
        <div className="stack">
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="section-title">{detail.sides.map(sideDisplayName).join(' vs. ')}</h2>
              <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {formatConfigSummary(detail.config)} · {fmtDateTime(detail.startedAt)}
              </p>
            </div>
            <div className="row">
              {detail.status === 'live' ? (
                <Button variant="primary" size="sm" onClick={onOpenLive}>
                  {t('history.openMatch')}
                </Button>
              ) : null}
              {detail.permissions.manage && !offline ? (
                <Button variant="danger-soft" size="sm" onClick={onDelete}>
                  <IconTrash size={16} />
                  {t('history.deleteMatch')}
                </Button>
              ) : null}
            </div>
          </div>

          {myParticipant?.consent === 'pending' ? (
            <div className="notice notice-warning">
              <div className="row-between" style={{ flex: 1, flexWrap: 'wrap' }}>
                <span>{t('history.consentPending')}</span>
                <div className="row">
                  <Button variant="primary" size="sm" disabled={consentBusy} onClick={() => onConsent('accepted')}>
                    {t('history.acceptParticipation')}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={consentBusy} onClick={() => onConsent('declined')}>
                    {t('history.declineParticipation')}
                  </Button>
                </div>
              </div>
            </div>
          ) : myParticipant?.consent === 'declined' ? (
            <div className="notice">
              <div className="row-between" style={{ flex: 1, flexWrap: 'wrap' }}>
                <span>{t('history.consentDeclined')}</span>
                <Button variant="secondary" size="sm" disabled={consentBusy} onClick={() => onConsent('accepted')}>
                  {t('history.acceptParticipation')}
                </Button>
              </div>
            </div>
          ) : myParticipant && detail.status === 'finished' && detail.sides.length > 1 ? (
            <div className="row-between muted" style={{ fontSize: 'var(--text-sm)' }}>
              <span>{t('history.consentAccepted')}</span>
              <Button variant="ghost" size="sm" disabled={consentBusy} onClick={() => onConsent('declined')}>
                {t('history.withdrawParticipation')}
              </Button>
            </div>
          ) : null}

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('match.statsColPlayer')}</th>
                  <th className="num">{t('match.legsShort')}</th>
                  {isX01 ? (
                    <>
                      <th className="num">{t('match.statsColAvg')}</th>
                      <th className="num">{t('match.statsColFirst9')}</th>
                      <th className="num">{t('match.statsColHigh')}</th>
                      <th className="num">{t('match.statsColHighCo')}</th>
                    </>
                  ) : (
                    <>
                      <th className="num">{t('match.statsColMpr')}</th>
                      <th className="num">{t('match.statsColMarks')}</th>
                    </>
                  )}
                  <th className="num">{t('match.statsColDarts')}</th>
                </tr>
              </thead>
              <tbody>
                {participants.map((p, idx) => {
                  const s = summaries[idx]
                  return (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 600 }}>{p.name}</td>
                      <td className="num">{state.sides[p.sideIdx].legsTotal}</td>
                      {isX01 ? (
                        <>
                          <td className="num">{fmtDec(s.average, 2)}</td>
                          <td className="num">{fmtDec(s.first9, 2)}</td>
                          <td className="num">{fmtInt(s.highest)}</td>
                          <td className="num">{fmtInt(s.highestCheckout)}</td>
                        </>
                      ) : (
                        <>
                          <td className="num">{fmtDec(s.marksPerRound, 2)}</td>
                          <td className="num">{fmtInt(s.marks)}</td>
                        </>
                      )}
                      <td className="num">{fmtInt(s.darts)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      {/* Leg-by-leg visits */}
      <div className="stack-sm">
        <h3 className="section-title">{t('history.legsBreakdown')}</h3>
        {legsGrouped.length === 0 ? (
          <Card>
            <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
              {t('match.noVisits')}
            </p>
          </Card>
        ) : (
          legsGrouped.map((group) => {
            const legInfo = state.legs.find((l) => l.set === group.set && l.leg === group.leg)
            const winnerName = legInfo ? sideDisplayName(detail.sides[legInfo.winner]) : null
            return (
              <div key={`${group.set}-${group.leg}`} className="leg-block">
                <div className="leg-block-head">
                  {winnerName
                    ? t('history.legHeader', { set: group.set, leg: group.leg, winner: winnerName })
                    : t('history.legHeaderLive', { set: group.set, leg: group.leg })}
                </div>
                {group.visits.map((v) => (
                  <div key={v.eventId} className="visit-row">
                    <div className="row" style={{ gap: 8, minWidth: 0 }}>
                      <span className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
                        {t('history.roundShort', { round: v.round })}
                      </span>
                      <span className="truncate" style={{ fontWeight: 600 }}>
                        {names.get(v.participant) ?? '–'}
                      </span>
                      {v.darts ? (
                        <span className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
                          {v.darts.map(formatDartLabel).join(' · ')}
                        </span>
                      ) : null}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      {v.checkout !== null ? (
                        <Badge tone="primary">{t('history.checkoutTag', { value: v.checkout })}</Badge>
                      ) : v.bust ? (
                        <Badge tone="danger">{t('history.bustTag')}</Badge>
                      ) : null}
                      <span className="tabular" style={{ fontWeight: 700 }}>
                        {v.bust
                          ? t('history.bustTag')
                          : isX01
                            ? `${v.score} → ${v.after}`
                            : `${v.marks ?? 0} M`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

import { useMemo, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { api, type MatchFilter } from '../api/endpoints'
import type { MatchDetail, MatchListItem } from '../api/types'
import { forgetPlayed } from '../app/ghosts'
import { usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { ChatSection } from '../chat/Chat'
import { bestResult, replay } from '../engine'
import { engineSides, loadAllLocal, removeLocal, toListItem, unsyncedIds } from '../match/localMatch'
import { useMatchDetail } from '../match/useMatchDetail'
import { errorText, fmtDateTime } from '../ui/format'
import { IconFilter } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { formatConfigSummary, mergeMatchLists, playedAgainst, sideDisplayName, visitsByLeg } from '../ui/matchHelpers'
import { formatPlace, formatResult, isDecidedByPoints, modeOptions } from '../ui/modes'
import { Modal } from '../ui/Modal'
import { PageHeader } from '../ui/PageHeader'
import { instantsOf, type Period } from '../ui/period'
import { PeriodPicker } from '../ui/PeriodPicker'
import { useToday } from '../ui/useToday'
import {
  Block,
  Button,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  OfflineBanner,
  Section,
  SelectInput,
  Toggle,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { MatchRow } from './MatchRow'
import { VisitSheet } from './match/VisitHistory'
import { MatchStatsView } from './stats/MatchStatsView'
import './HistoryScreen.css'

export function HistoryScreen() {
  const { t } = useTranslation()
  const me = useMe()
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
  const [period, setPeriod] = useState<Period>({ preset: 'all' })
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  const today = useToday()
  const playersQuery = usePlayers()

  const filter = useMemo<Omit<MatchFilter, 'cursor'>>(() => {
    const f: Omit<MatchFilter, 'cursor'> = instantsOf(period, today)
    if (status) f.status = status
    if (mode) f.mode = mode
    if (context) f.context = context
    if (opponent) f.opponent = opponent
    return f
  }, [status, mode, context, opponent, period, today])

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
    const localItems = (localQuery.data ?? []).map(toListItem)
    // The server has filtered its own. A copy from here that replaces one of them has to fit as well.
    const fits = (m: MatchListItem) => {
      if (status && m.status !== status) return false
      if (mode && m.config.mode !== mode) return false
      if (context && m.context !== context) return false
      if (opponent && !playedAgainst(m, me.playerId, opponent)) return false
      if (filter.from && Date.parse(m.startedAt) < Date.parse(filter.from)) return false
      if (filter.to && Date.parse(m.startedAt) > Date.parse(filter.to)) return false
      return true
    }
    return mergeMatchLists(localItems, serverItems, unsyncedIds(localQuery.data ?? []))
      .filter((m) => !localItems.includes(m) || fits(m))
  }, [listQuery.data, localQuery.data, status, mode, context, opponent, filter, me.playerId])

  // Next to a list the latest match is open right away.
  const shownId = selectedId ?? (layout === 'phone' ? null : (matches[0]?.id ?? null))
  const { query: detailQuery, detail } = useMatchDetail(shownId, offline)

  const participationMutation = useMutation({
    mutationFn: ({ id, consent }: { id: string; consent: 'accepted' | 'declined' }) =>
      api.setParticipation(id, consent),
    onSuccess: (_, { id }) => {
      void queries.invalidateQueries({ queryKey: ['match-detail', id] })
      void queries.invalidateQueries({ queryKey: ['matches'] })
      void queries.invalidateQueries({ queryKey: ['stats'] })
      forgetPlayed(queries)
      toast.show(t('common.saved'), 'primary')
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.deleteMatch(id)
      await removeLocal(id)
    },
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['local-matches'] })
      setDeleteTarget(null)
      setSearchParams({})
      void queries.invalidateQueries({ queryKey: ['matches'] })
      void queries.invalidateQueries({ queryKey: ['stats'] })
      forgetPlayed(queries)
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const selectMatch = (id: string) => setSearchParams({ match: id })

  // What was open need not be in the new selection.
  const narrow = <T,>(set: (value: T) => void) => (value: T) => {
    set(value)
    if (selectedId) setSearchParams({}, { replace: true })
  }

  const showDetailOnly = layout === 'phone' && Boolean(selectedId)

  const filterCount = [status, mode, context, opponent, period.preset === 'all' ? '' : 'period'].filter(Boolean).length
  const select = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: { value: string; label: string }[],
  ) => (
    <Field label={label} htmlFor={id}>
      <SelectInput id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </SelectInput>
    </Field>
  )
  const any = { value: '', label: t('common.all') }
  const filters = (
    <>
      <PeriodPicker label={t('stats.range')} value={period} onChange={narrow(setPeriod)} />
      {select('hist-status', t('history.filterStatus'), status, narrow(setStatus), [
        any,
        { value: 'live', label: t('history.statusLive') },
        { value: 'finished', label: t('history.statusFinished') },
        { value: 'aborted', label: t('history.statusAborted') },
      ])}
      {select('hist-mode', t('stats.mode'), mode, narrow(setMode), [
        any,
        ...modeOptions(),
      ])}
      {select('hist-context', t('stats.context'), context, narrow(setContext), [
        any,
        { value: 'match', label: t('stats.contextMatch') },
        { value: 'training', label: t('stats.contextTraining') },
      ])}
      {select('hist-opponent', t('stats.opponent'), opponent, narrow(setOpponent), [
        { value: '', label: t('stats.allOpponents') },
        ...(playersQuery.data ?? []).filter((p) => !p.isMe).map((p) => ({ value: p.id, label: p.name })),
      ])}
    </>
  )

  const list =
    listQuery.isLoading && matches.length === 0 ? (
      <LoadingState />
    ) : listQuery.isError && matches.length === 0 ? (
      <ErrorState message={errorText(listQuery.error)} onRetry={() => void listQuery.refetch()} />
    ) : matches.length === 0 ? (
      <EmptyState title={t('history.emptyTitle')} description={t('history.emptyDesc')} />
    ) : (
      <Section className="history-list">
        <div className="list">
          {matches.map((m) => (
            <MatchRow key={m.id} match={m} selected={shownId === m.id} onClick={() => selectMatch(m.id)} />
          ))}
        </div>
        {listQuery.hasNextPage ? (
          <Button full disabled={listQuery.isFetchingNextPage} onClick={() => void listQuery.fetchNextPage()}>
            {t('common.loadMore')}
          </Button>
        ) : null}
      </Section>
    )

  const detailPane = detail ? (
    <MatchHistoryDetail
      key={detail.id}
      detail={detail}
      offline={offline}
      onOpenLive={() => navigate(`/match/${detail.id}`)}
      onConsent={(consent) => participationMutation.mutate({ id: detail.id, consent })}
      onDelete={() => setDeleteTarget(detail.id)}
      consentBusy={participationMutation.isPending}
    />
  ) : detailQuery.isLoading ? (
    <LoadingState />
  ) : detailQuery.isError ? (
    <ErrorState message={errorText(detailQuery.error)} onRetry={() => void detailQuery.refetch()} />
  ) : (
    <EmptyState title={t('errors.offline')} />
  )

  return (
    <div className="page">
      <PageHeader title={showDetailOnly ? t('stats.match') : t('history.title')} back={showDetailOnly ? '/history' : undefined}>
        {layout === 'phone' && !showDetailOnly ? (
          <Button onClick={() => setFiltersOpen(true)}>
            <IconFilter size={20} />
            {t('stats.filter')}
            {filterCount > 0 ? ` (${filterCount})` : ''}
          </Button>
        ) : null}
      </PageHeader>

      {offline ? <OfflineBanner /> : null}

      {layout === 'phone' ? (
        <Modal open={filtersOpen} title={t('stats.filter')} onClose={() => setFiltersOpen(false)}>
          <div className="stack">
            {filters}
            <Button variant="primary" size="lg" full onClick={() => setFiltersOpen(false)}>
              {t('stats.show')}
            </Button>
          </div>
        </Modal>
      ) : (
        <Block className="filter-bar">{filters}</Block>
      )}

      {layout === 'phone' ? (
        showDetailOnly ? (
          detailPane
        ) : (
          list
        )
      ) : (
        <div className="master-detail">
          {list}
          {shownId ? <div className="detail-pane">{detailPane}</div> : null}
        </div>
      )}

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
  const state = useMemo(() => replay(detail.config, engineSides(detail), detail.events), [detail])
  const legs = useMemo(() => visitsByLeg(state.visits), [state])
  const myParticipant = offline
    ? undefined
    : detail.sides.flatMap((s) => s.members).find((p) => p.playerId === me.playerId)
  const withSets = detail.config.format.sets > 1
  const winnerOf = (set: number, leg: number) => state.legs.find((l) => l.set === set && l.leg === leg)?.winner

  return (
    <div className="detail">
      <Section>
        {/* The rows of the list are told from the own side. Here everyone keeps the place they had at the board. */}
        <div className={detail.sides.length === 2 ? 'result result-duel' : 'result'}>
          {detail.sides.map((side, i) => (
            <div key={i} className="result-side">
              <span className="result-name truncate">{sideDisplayName(side)}</span>
              <span className="result-score fig">
                {detail.config.format.places
                  ? formatPlace(state.sides[i].place)
                  : isDecidedByPoints(detail.config) && detail.sides.length === 1
                  ? formatResult(detail.config, bestResult(detail.config, engineSides(detail), state, 0) ?? state.sides[0].points)
                  : isDecidedByPoints(detail.config)
                    ? state.sides[i].points
                    : withSets
                      ? state.sides[i].setsWon
                      : state.sides[i].legsTotal}
              </span>
            </div>
          ))}
        </div>
        <p className="muted small">
          {formatConfigSummary(detail.config)}, {fmtDateTime(detail.startedAt)}
          {detail.status === 'aborted' ? `, ${t('history.statusAborted')}` : ''}
        </p>
        {detail.status === 'live' ? (
          <Button variant="primary" size="lg" onClick={onOpenLive}>
            {t('history.openMatch')}
          </Button>
        ) : null}
        {myParticipant && myParticipant.consent !== 'pending' && (detail.status === 'finished' || myParticipant.consent === 'declined') ? (
          <Block className="block-rows detail-counts">
            <Toggle
              id="history-counts"
              label={t('history.counts')}
              checked={myParticipant.consent === 'accepted'}
              disabled={consentBusy}
              onChange={(counts) => onConsent(counts ? 'accepted' : 'declined')}
            />
          </Block>
        ) : null}
      </Section>

      {/* Whether to play in a match that waits is asked there: a no would end it for everybody. */}
      {myParticipant?.consent === 'pending' && !detail.waiting ? (
        <Notice tone="warning">
          <span>{t('history.consentPending')}</span>
          <div className="row notice-actions">
            <Button size="sm" disabled={consentBusy} onClick={() => onConsent('accepted')}>
              {t('history.acceptParticipation')}
            </Button>
            <Button variant="ghost" size="sm" disabled={consentBusy} onClick={() => onConsent('declined')}>
              {t('history.declineParticipation')}
            </Button>
          </div>
        </Notice>
      ) : null}

      <MatchStatsView meta={detail} state={state} />

      <ChatSection match={detail.id} remote={detail.remote} offline={offline} />

      {legs.map((leg) => {
        const winner = winnerOf(leg.set, leg.leg)
        return (
          <Section
            key={`${leg.set}-${leg.leg}`}
            title={withSets ? t('match.setLeg', { set: leg.set, leg: leg.leg }) : t('history.leg', { leg: leg.leg })}
            aside={
              winner !== undefined && detail.sides.length > 1 ? (
                <span className="small muted">{t('match.wonBy', { name: sideDisplayName(detail.sides[winner]) })}</span>
              ) : null
            }
          >
            <VisitSheet meta={detail} visits={leg.visits} fromStart />
          </Section>
        )
      })}

      {detail.permissions.manage && !offline ? (
        <Block className="block-rows">
          <button type="button" className="menu-row menu-row-danger" onClick={onDelete}>
            {t('history.deleteMatch')}
          </button>
        </Block>
      ) : null}
    </div>
  )
}

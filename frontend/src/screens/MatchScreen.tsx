import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { api } from '../api/endpoints'
import type { Player } from '../api/types'
import { usePlayers } from '../app/players'
import { usePwaUpdate } from '../app/pwaContext'
import { useMe, useSession } from '../app/session'
import type { VisitInput, VisitRecord } from '../engine'
import { eventsOf } from '../match/localMatch'
import { rematchSides, startMatch } from '../match/startMatch'
import { useMatch } from '../match/useMatch'
import { errorText } from '../ui/format'
import { IconChevronLeft, IconHistory, IconKeypad, IconMore, IconPlay, IconStats } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { formatModeShort, sideDisplayName } from '../ui/matchHelpers'
import { Modal } from '../ui/Modal'
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  SegmentedControl,
  Toggle,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { CricketInput, CricketMarksTable } from './match/CricketView'
import { DetailedInput } from './match/DetailedInput'
import { MatchSummary } from './match/MatchSummary'
import { QuickKeypad } from './match/QuickKeypad'
import { Scoreboard } from './match/Scoreboard'
import { AmendVisitSheet, VisitHistoryList } from './match/VisitHistory'
import { MatchStatsView } from './stats/MatchStatsView'
import './match/MatchScreen.css'

export function MatchScreen() {
  const { id } = useParams<{ id: string }>()
  if (!id) return null
  return <MatchScreenInner key={id} id={id} />
}

function MatchScreenInner({ id }: { id: string }) {
  const { t } = useTranslation()
  const me = useMe()
  const { state: sessionState } = useSession()
  const { view, session } = useMatch(id)
  const { setVisitInProgress, registerMatchSession } = usePwaUpdate()
  const layout = useLayout()
  const navigate = useNavigate()
  const toast = useToast()
  const queries = useQueryClient()
  const playersQuery = usePlayers()

  const [inputMode, setInputMode] = useState<'quick' | 'detailed'>(me.settings.inputMode)
  const [previewPoints, setPreviewPoints] = useState<number | null>(null)
  const [dartsLeft, setDartsLeft] = useState<number>(3)
  const [menuOpen, setMenuOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [abortOpen, setAbortOpen] = useState(false)
  const [scorekeepersOpen, setScorekeepersOpen] = useState(false)
  const [amending, setAmending] = useState<VisitRecord | null>(null)
  const [legNotice, setLegNotice] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState(false)

  // Register active match session so PWA updates wait for session.settled()
  useEffect(() => {
    registerMatchSession(session)
    return () => {
      registerMatchSession(null)
      setVisitInProgress(false)
      // Lists and statistics elsewhere have to show what was just played.
      void session.settled().then(() => {
        for (const key of ['local-matches', 'matches', 'match-detail', 'stats']) {
          void queries.invalidateQueries({ queryKey: [key] })
        }
      })
    }
  }, [session, registerMatchSession, setVisitInProgress, queries])

  // Clear leg-won banner automatically
  const legNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => {
      if (legNoticeTimer.current) clearTimeout(legNoticeTimer.current)
    }
  }, [])

  const handleScore = useCallback(
    (visit: VisitInput) => {
      try {
        const beforeLegs = view.state?.legs.length ?? 0
        const nextState = session.score(visit)
        setPreviewPoints(null)
        setDartsLeft(3)
        if (nextState.status === 'live' && nextState.legs.length > beforeLegs && view.match) {
          const won = nextState.legs[nextState.legs.length - 1]
          const winnerSide = view.match.meta.sides[won.winner]
          if (winnerSide) {
            setLegNotice(t('match.legWon', { name: sideDisplayName(winnerSide), leg: won.leg }))
            if (legNoticeTimer.current) clearTimeout(legNoticeTimer.current)
            legNoticeTimer.current = setTimeout(() => setLegNotice(null), 3200)
          }
        }
      } catch (err) {
        toast.show(errorText(err), 'danger')
      }
    },
    [session, toast, view.state, view.match, t],
  )

  const handleUndo = useCallback(() => {
    try {
      session.undo()
      setPreviewPoints(null)
      setDartsLeft(3)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    }
  }, [session, toast])

  const handleAmend = useCallback(
    (eventId: string, visit: VisitInput) => {
      session.amend(eventId, visit)
      toast.show(t('common.saved'), 'primary')
    },
    [session, toast, t],
  )

  // Global keyboard shortcuts on desktop: Ctrl/Cmd+Z or U = undo, D = toggle input mode
  useEffect(() => {
    const canScoreNow = view.canScore && view.state?.status === 'live'
    const isX01 = view.match?.meta.config.mode === 'x01'
    const onKeyDown = (e: KeyboardEvent) => {
      if (!canScoreNow) return
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (document.querySelector('[role="dialog"]')) return

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if ((view.state?.visits.length ?? 0) > 0) {
          e.preventDefault()
          handleUndo()
        }
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key.toLowerCase() === 'u' && (view.state?.visits.length ?? 0) > 0) {
          e.preventDefault()
          handleUndo()
        } else if (e.key.toLowerCase() === 'd' && isX01) {
          e.preventDefault()
          setInputMode((m) => (m === 'quick' ? 'detailed' : 'quick'))
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [view.canScore, view.state?.status, view.state?.visits.length, view.match?.meta.config.mode, handleUndo])

  const handleClaim = async () => {
    setBusyAction(true)
    try {
      await session.claim()
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusyAction(false)
    }
  }

  const handleDiscardLocal = async () => {
    setBusyAction(true)
    try {
      await session.discardLocal()
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusyAction(false)
    }
  }

  const handleAbort = async () => {
    setBusyAction(true)
    try {
      await session.abort()
      setAbortOpen(false)
      void queries.invalidateQueries({ queryKey: ['local-matches'] })
      void queries.invalidateQueries({ queryKey: ['matches'] })
      navigate('/')
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusyAction(false)
    }
  }

  const handleRematch = async () => {
    if (!view.match) return
    setBusyAction(true)
    try {
      const byId = new Map<string, Player>((playersQuery.data ?? []).map((p) => [p.id, p]))
      const rotated = rematchSides(view.match)
      const sides = rotated.map((s) => ({
        name: s.name,
        players: s.playerIds.map((pid) => {
          const known = byId.get(pid)
          if (known) return known
          const found = view.match!.meta.sides.flatMap((ms) => ms.members).find((m) => m.playerId === pid)
          return {
            id: pid,
            name: found?.name ?? 'Player',
            type: found?.type ?? 'guest',
            userId: null,
            isMe: pid === me.playerId,
            canManage: false,
            archived: false,
          } satisfies Player
        }),
      }))
      const nextId = await startMatch({
        me,
        config: view.match.meta.config,
        context: view.match.meta.context,
        sides,
      })
      navigate(`/match/${nextId}`)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusyAction(false)
    }
  }

  const participantNames = useMemo(() => {
    const map = new Map<string, string>()
    if (!view.match) return map
    for (const s of view.match.meta.sides) {
      for (const m of s.members) map.set(m.id, m.name)
    }
    return map
  }, [view.match])

  const handleDetailedPreview = useCallback((pts: number | null, left: number) => {
    setPreviewPoints(pts)
    setDartsLeft(left)
  }, [])

  const switchInput = (mode: 'quick' | 'detailed') => {
    setInputMode(mode)
    setPreviewPoints(null)
    setDartsLeft(3)
  }
  const otherInput = inputMode === 'quick' ? 'detailed' : 'quick'
  const otherInputLabel = t(otherInput === 'quick' ? 'match.switchToQuick' : 'match.switchToDetailed')

  if (view.phase === 'loading') {
    return (
      <div className="match-root" style={{ justifyContent: 'center' }}>
        <LoadingState />
      </div>
    )
  }

  if (view.phase === 'missing') {
    return (
      <div className="page">
        <EmptyState
          title={t('match.missingTitle')}
          description={t('match.missingDesc')}
          action={
            <Button variant="primary" onClick={() => navigate('/')}>
              {t('match.backHome')}
            </Button>
          }
        />
      </div>
    )
  }

  if (view.phase === 'error' || !view.match || !view.state) {
    return (
      <div className="page">
        <ErrorState message={t('errors.offline')} onRetry={() => void session.flush()} />
      </div>
    )
  }

  const { match, state } = view
  const meta = match.meta
  const isX01 = meta.config.mode === 'x01'
  const isAborted = meta.status === 'aborted'
  const isFinished = state.status === 'finished'
  const isLive = !isAborted && !isFinished

  const syncTone =
    view.sync === 'synced'
      ? 'primary'
      : view.sync === 'pending'
        ? 'neutral'
        : view.sync === 'offline'
          ? 'warning'
          : 'danger'
  const syncLabel =
    view.sync === 'synced'
      ? t('match.syncSynced')
      : view.sync === 'pending'
        ? t('match.syncPending')
        : view.sync === 'offline'
          ? t('match.syncOffline')
          : t('match.syncConflict')

  const activeSideState = state.throwerSide !== null ? state.sides[state.throwerSide] : null
  const canUndo = view.canScore && state.visits.length > 0
  const conflict = match.conflict
  const offline = sessionState.status === 'ready' && sessionState.offline

  return (
    <div className="match-root">
      {/* Top Bar */}
      <header className="match-topbar">
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t('match.leaveMatch')}
          onClick={() => navigate('/')}
        >
          <IconChevronLeft size={20} />
        </Button>

        <div className="match-topbar-title">
          <span className="match-topbar-mode truncate">{formatModeShort(meta.config)}</span>
          <span className="match-topbar-sub">
            {meta.config.format.sets > 1
              ? t('match.setLeg', { set: state.set, leg: state.leg })
              : t('match.leg', { leg: state.leg })}
          </span>
        </div>

        <div className="row" style={{ gap: 6 }}>
          {layout !== 'phone' || view.sync !== 'synced' ? (
            <Badge tone={syncTone}>{syncLabel}</Badge>
          ) : (
            <span
              className="sync-dot-ok"
              title={syncLabel}
              aria-label={syncLabel}
            />
          )}

          {layout !== 'phone' && isLive && isX01 && view.canScore ? (
            <SegmentedControl
              ariaLabel={t('match.quickMode')}
              value={inputMode}
              onChange={switchInput}
              options={[
                { value: 'quick', label: t('match.quickMode') },
                { value: 'detailed', label: t('match.detailedMode') },
              ]}
            />
          ) : null}

          {layout === 'phone' && isLive && isX01 && view.canScore ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={otherInputLabel}
              title={otherInputLabel}
              onClick={() => switchInput(otherInput)}
            >
              {otherInput === 'quick' ? <IconKeypad size={18} /> : <IconPlay size={18} />}
            </Button>
          ) : null}

          {layout === 'phone' && isLive ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={t('match.history')}
              onClick={() => setHistoryOpen(true)}
            >
              <IconHistory size={18} />
            </Button>
          ) : null}

          {isLive ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={t('match.menu')}
              onClick={() => setMenuOpen(true)}
            >
              <IconMore size={18} />
            </Button>
          ) : null}
        </div>
      </header>

      {/* Contextual status banners */}
      {view.otherTab || view.storageFailed || (!view.canScore && isLive) || legNotice ? (
        <div className="match-banners">
          {legNotice ? (
            <div className="leg-won-banner" role="status">
              {legNotice}
            </div>
          ) : null}

          {view.storageFailed ? (
            <div className="notice notice-danger" role="alert">
              <span>{t('match.storageFailed')}</span>
            </div>
          ) : null}

          {view.otherTab ? (
            <div className="notice notice-warning" role="status">
              <span>{t('match.otherTabNotice')}</span>
            </div>
          ) : null}

          {!view.canScore && !view.otherTab && isLive ? (
            <div className="notice notice-primary" role="status">
              <div className="row-between" style={{ flex: 1, flexWrap: 'wrap' }}>
                <div>
                  <strong>{t('match.readOnlyBanner')}</strong>
                  {meta.controllerName ? (
                    <span className="muted" style={{ marginLeft: 8 }}>
                      {t('match.controlledBy', { name: meta.controllerName })}
                    </span>
                  ) : null}
                </div>
                {view.canClaim ? (
                  <Button variant="primary" size="sm" disabled={busyAction || offline} onClick={handleClaim}>
                    {busyAction ? t('match.takingOver') : t('match.takeOver')}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Main Content */}
      {isAborted ? (
        <div className="page">
          <EmptyState
            title={t('match.abortedTitle')}
            action={
              <Button variant="primary" onClick={() => navigate('/')}>
                {t('match.backHome')}
              </Button>
            }
          />
        </div>
      ) : isFinished ? (
        <MatchSummary
          meta={meta}
          state={state}
          canUndo={canUndo}
          onUndo={handleUndo}
          onRematch={handleRematch}
          onBackHome={() => navigate('/')}
          rematchBusy={busyAction}
        />
      ) : (
        <div className={`match-body ${isX01 ? 'match-x01' : ''}`}>
          <div className="match-left">
            {isX01 ? (
              <Scoreboard
                meta={meta}
                state={state}
                preferredDoubles={me.settings.preferredDoubles}
                dartsLeft={inputMode === 'detailed' ? dartsLeft : 3}
                previewPoints={previewPoints}
              />
            ) : (
              <CricketMarksTable meta={meta} state={state} />
            )}

            {layout !== 'phone' || (isX01 && view.canScore && meta.sides.length <= 4) ? (
              <VisitHistoryList
                meta={meta}
                state={state}
                canAmend={view.canScore}
                onSelectVisit={setAmending}
              />
            ) : null}
          </div>

          {view.canScore && state.thrower && activeSideState ? (
            <div className="match-right">
              {isX01 && meta.config.mode === 'x01' ? (
                inputMode === 'quick' ? (
                  <QuickKeypad
                    key={`${state.set}-${state.leg}-${state.visits.length}`}
                    participant={state.thrower}
                    before={activeSideState.points}
                    opened={activeSideState.opened}
                    config={meta.config}
                    canUndo={canUndo}
                    onCommit={handleScore}
                    onUndo={handleUndo}
                    onPreviewChange={setPreviewPoints}
                    onBusyChange={setVisitInProgress}
                  />
                ) : (
                  <DetailedInput
                    key={`${state.set}-${state.leg}-${state.visits.length}`}
                    participant={state.thrower}
                    before={activeSideState.points}
                    opened={activeSideState.opened}
                    config={meta.config}
                    canUndo={canUndo}
                    onCommit={handleScore}
                    onUndo={handleUndo}
                    onPreviewChange={handleDetailedPreview}
                    onBusyChange={setVisitInProgress}
                  />
                )
              ) : (
                <CricketInput
                  key={`${state.set}-${state.leg}-${state.visits.length}`}
                  meta={meta}
                  events={eventsOf(match)}
                  participant={state.thrower}
                  canUndo={canUndo}
                  onCommit={handleScore}
                  onUndo={handleUndo}
                  onBusyChange={setVisitInProgress}
                />
              )}
            </div>
          ) : layout === 'phone' ? (
            <VisitHistoryList meta={meta} state={state} canAmend={false} />
          ) : null}
        </div>
      )}

      {/* Desktop keyboard shortcut strip */}
      {isLive && view.canScore ? (
        <div className="shortcuts-bar">{t('match.shortcuts')}</div>
      ) : null}

      {/* Phone Visit History Sheet */}
      <Modal open={historyOpen} title={t('match.history')} onClose={() => setHistoryOpen(false)}>
        <VisitHistoryList
          meta={meta}
          state={state}
          canAmend={view.canScore}
          onSelectVisit={(v) => {
            setHistoryOpen(false)
            setAmending(v)
          }}
        />
      </Modal>

      {/* Amend Visit Sheet */}
      <AmendVisitSheet
        visit={amending}
        playerName={amending ? (participantNames.get(amending.participant) ?? '') : ''}
        mode={meta.config.mode}
        onClose={() => setAmending(null)}
        onSave={handleAmend}
      />

      {/* Match Actions Menu */}
      <Modal open={menuOpen} title={formatModeShort(meta.config)} onClose={() => setMenuOpen(false)}>
        <div className="stack-sm">
          <Button
            variant="secondary"
            full
            onClick={() => {
              setMenuOpen(false)
              setStatsOpen(true)
            }}
          >
            <IconStats size={18} />
            {t('match.summary')}
          </Button>

          {meta.permissions.manage && !offline && match.create === null ? (
            <Button
              variant="secondary"
              full
              onClick={() => {
                setMenuOpen(false)
                setScorekeepersOpen(true)
              }}
            >
              {t('match.scorekeepers')}
            </Button>
          ) : null}

          <Button
            variant="secondary"
            full
            onClick={() => {
              setMenuOpen(false)
              navigate('/')
            }}
          >
            {t('match.leaveMatch')}
          </Button>

          {view.canScore ? (
            <Button
              variant="danger-soft"
              full
              onClick={() => {
                setMenuOpen(false)
                setAbortOpen(true)
              }}
            >
              {t('match.abortMatch')}
            </Button>
          ) : null}
        </div>
      </Modal>

      {/* Statistics while the match is running */}
      <Modal open={statsOpen} wide title={t('match.summary')} onClose={() => setStatsOpen(false)}>
        {statsOpen ? <MatchStatsView meta={meta} state={state} /> : null}
      </Modal>

      {/* Abort Confirmation */}
      <Modal
        open={abortOpen}
        title={t('match.abortConfirmTitle')}
        onClose={() => setAbortOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAbortOpen(false)} disabled={busyAction}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={handleAbort} disabled={busyAction}>
              {t('match.abortMatch')}
            </Button>
          </>
        }
      >
        <p className="muted">{t('match.abortConfirmDesc')}</p>
      </Modal>

      {/* Scorekeepers Dialog */}
      <ScorekeepersModal
        open={scorekeepersOpen}
        matchId={meta.id}
        initialIds={meta.scorekeepers}
        onClose={() => setScorekeepersOpen(false)}
      />

      {/* Conflict Resolution Dialog */}
      <Modal
        open={conflict !== null}
        title={t('match.conflictTitle')}
        onClose={() => undefined}
        dismissible={false}
      >
        {conflict ? (
          <div className="stack">
            <p>
              {conflict.reason === 'lease_lost'
                ? t('match.conflictLease')
                : conflict.reason === 'version_conflict'
                  ? t('match.conflictVersion')
                  : t('match.conflictRejected')}
            </p>
            <div className="notice notice-danger">
              <span>
                {match.outbox.length > 0
                  ? t('match.conflictLoss', { count: match.outbox.length })
                  : t('match.conflictNoLoss')}
              </span>
            </div>
            <div className="stack-sm">
              {conflict.reason === 'lease_lost' && meta.permissions.score ? (
                <Button variant="primary" full disabled={busyAction} onClick={handleClaim}>
                  {t('match.conflictClaim')}
                </Button>
              ) : null}
              <Button variant="danger-soft" full disabled={busyAction} onClick={handleDiscardLocal}>
                {t('match.conflictDiscard')}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}

function ScorekeepersModal({
  open,
  matchId,
  initialIds,
  onClose,
}: {
  open: boolean
  matchId: string
  initialIds: number[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal open={open} title={t('match.scorekeepers')} onClose={onClose}>
      {open ? (
        <ScorekeepersForm
          key={`${matchId}-${initialIds.join(',')}`}
          matchId={matchId}
          initialIds={initialIds}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  )
}

function ScorekeepersForm({
  matchId,
  initialIds,
  onClose,
}: {
  matchId: string
  initialIds: number[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [selected, setSelected] = useState<number[]>(initialIds)
  const playersQuery = usePlayers()
  const users = (playersQuery.data ?? []).flatMap((p) =>
    p.userId !== null && !p.isMe ? [{ id: p.userId, name: p.name }] : [],
  )
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    try {
      await api.setScorekeepers(matchId, selected)
      toast.show(t('match.scorekeepersSaved'), 'primary')
      onClose()
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="stack">
      <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
        {t('match.scorekeepersHint')}
      </p>
      {users.length === 0 ? (
        <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
          {t('common.noData')}
        </p>
      ) : (
        <div className="stack-sm">
          {users.map((u) => (
            <Toggle
              key={u.id}
              id={`sk-${u.id}`}
              label={u.name}
              checked={selected.includes(u.id)}
              onChange={(checked) =>
                setSelected((prev) => (checked ? [...prev, u.id] : prev.filter((id) => id !== u.id)))
              }
            />
          ))}
        </div>
      )}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Button variant="ghost" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" disabled={saving || users.length === 0} onClick={save}>
          {t('common.save')}
        </Button>
      </div>
    </div>
  )
}

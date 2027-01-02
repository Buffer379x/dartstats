import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Consent, Ghost, MatchMeta, Player } from '../api/types'
import { ghostsQuery } from '../app/ghosts'
import { usePlayers } from '../app/players'
import { usePwaUpdate } from '../app/pwaContext'
import { useMe, useSession } from '../app/session'
import { CallerToggle } from '../caller/CallerToggle'
import { useCaller } from '../caller/useCaller'
import { ChatButton, ChatDialog, ChatSection } from '../chat/Chat'
import { useChat } from '../chat/useChat'
import { effectiveVisits, type DartCode, type VisitInput, type VisitRecord } from '../engine'
import { botsIn, courseOf, undoSteps } from '../match/bots'
import { botVisit } from '../match/botThrow'
import { ghostOf, ghostRules, ghostVisit, nextGhost } from '../match/ghost'
import { eventsOf } from '../match/localMatch'
import { rematchSides, startMatch } from '../match/startMatch'
import { useMatch } from '../match/useMatch'
import { dartShort, errorText, fmtDate } from '../ui/format'
import { IconChevronLeft, IconChevronRight, IconDart, IconHistory, IconKeypad, IconMore, IconUndo } from '../ui/icons'
import { GuideDialog } from '../ui/Guide'
import { guideOf } from '../ui/guides'
import { useLayout } from '../ui/layout'
import { formatModeShort, formatRules, latestVisits, sideDisplayName, visitsByLeg } from '../ui/matchHelpers'
import { formatPlace, isDecidedByPoints, matchProgress, modeName, pointsLabel, targetLabel } from '../ui/modes'
import { Modal } from '../ui/Modal'
import {
  Block,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  SegmentedControl,
  Tag,
  Toggle,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { ShareBoardDialog } from './codes/ShareBoardDialog'
import { BotInput, type BotVisit } from './match/BotInput'
import { CricketInput, CricketMarks } from './match/CricketView'
import { DetailedInput, type OnBoard } from './match/DetailedInput'
import { InvitePanel } from './match/InvitePanel'
import { MatchSummary } from './match/MatchSummary'
import { QuickKeypad } from './match/QuickKeypad'
import { Scoreboard, useCheckoutRoute } from './match/Scoreboard'
import { TargetInput } from './match/TargetInput'
import { AmendVisitSheet, VisitSheet } from './match/VisitHistory'
import { aimsOf, endingOf, previewX01Darts, scoringOf, sidesAfter } from './match/visitLogic'
import { Comparison } from './stats/Comparison'
import { MatchStatsView } from './stats/MatchStatsView'
import './match/MatchScreen.css'


/** Goes along on the way to a match that somebody else has begun for both, with the account that wants it. */
const coming = (account: number) => ({ coming: account })

/** A bot has no favourites. */
const NO_DOUBLES: number[] = []

export function MatchScreen() {
  const { id } = useParams<{ id: string }>()
  if (!id) return null
  return <MatchScreenInner key={id} id={id} />
}

function MatchScreenInner({ id }: { id: string }) {
  const { t } = useTranslation()
  const me = useMe()
  const { state: sessionState } = useSession()
  const { view, session } = useMatch(id, me)
  const { setVisitInProgress, registerMatchSession } = usePwaUpdate()
  const layout = useLayout()
  const navigate = useNavigate()
  const toast = useToast()
  const queries = useQueryClient()
  const playersQuery = usePlayers()

  const [inputMode, setInputMode] = useState<'quick' | 'detailed'>(me.settings.inputMode)
  /** The visit being entered. It belongs to one turn only: another device may take over in the middle of it. */
  const [preview, setPreview] = useState<{ turn: string; points: number | null; dartsLeft: number; opened?: boolean; darts?: DartCode[] } | null>(null)
  const [entering, setEntering] = useState(false)
  /** Whether this visit has to be confirmed. Settled with its first dart, whatever is changed on another device. */
  const [confirming, setConfirming] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [abortOpen, setAbortOpen] = useState(false)
  const [scorekeepersOpen, setScorekeepersOpen] = useState(false)
  const [boardOpen, setBoardOpen] = useState(false)
  const [amending, setAmending] = useState<VisitRecord | null>(null)
  /** Counts corrections. A bot in the middle of its visit starts over, since what it throws at may have changed. */
  const [amended, setAmended] = useState(0)
  /** What just happened on the board. It goes away by itself. */
  const [event, setEvent] = useState<{ legWon?: string; bustSide?: number } | null>(null)
  const [busyAction, setBusyAction] = useState(false)
  const [onBoard, setOnBoard] = useState<OnBoard>(false)
  /** What has been taken back since the last entry, the latest at the end, and everything that came before it. */
  const [takenBack, setTakenBack] = useState<{ before: string; visits: VisitInput[] }[]>([])

  useEffect(() => {
    const turned = matchMedia('(orientation: landscape)')
    const forget = () => setOnBoard((shown) => shown && {})
    turned.addEventListener('change', forget)
    return () => turned.removeEventListener('change', forget)
  }, [])

  useCaller(view.match?.meta, view.state)

  // Register active match session so PWA updates wait for session.settled()
  useEffect(() => {
    registerMatchSession(session)
    // This may be the last match now. Who goes back to the setup begins with it.
    void queries.invalidateQueries({ queryKey: ['last-setup'], refetchType: 'none' })
    return () => {
      registerMatchSession(null)
      setVisitInProgress(false)
      // Lists and statistics elsewhere have to show what was just played.
      void session.settled().then(() => {
        for (const key of ['local-matches', 'matches', 'match-detail', 'stats', 'ghosts', 'ghost-legs', 'last-setup', 'tournaments']) {
          void queries.invalidateQueries({ queryKey: [key] })
        }
      })
    }
  }, [session, registerMatchSession, setVisitInProgress, queries])

  const { movedTo } = view
  useEffect(() => {
    if (movedTo) void navigate(`/match/${movedTo}`, { replace: true, state: coming(me.id) })
  }, [me.id, movedTo, navigate])

  const live = view.match?.meta
  const chat = useChat(id, me, live?.remote === true && view.match?.create === null, live?.revision)
  const ownConsent = live?.sides.flatMap((s) => s.members).find((m) => m.playerId === me.playerId)?.consent
  const invited = live?.waiting === true && live.status === 'live' && ownConsent === 'pending'
  // Whoever has asked for the rematch as well need not be asked. Somebody else on the same device does.
  const { state: cameWith } = useLocation() as { state: unknown }
  const comes = (cameWith as ReturnType<typeof coming> | null)?.coming === me.id
  const answered = useRef(false)
  useEffect(() => {
    if (!comes || !invited || answered.current) return
    answered.current = true
    // If it fails the question is still there.
    session.answer('accepted').catch(() => undefined)
  }, [comes, invited, session])

  // What the others do once it is over goes for everybody who still looks at the result: one goes home, or the next
  // match begins. Only what happens now, so that an old result can be looked at in peace.
  const followed = useRef<{ closed: boolean; rematch: string | null } | null>(null)
  const over = live?.status === 'finished' && ownConsent !== undefined
  // A copy on this device may be older than what the others did in the meantime.
  const known = view.fresh && live !== undefined
  const closed = live?.closed === true
  const rematch = live?.rematch ?? null
  useEffect(() => {
    if (!known) return
    followed.current ??= { closed, rematch }
    const before = followed.current
    // Nobody is torn from what they are writing.
    if (!over || busyAction || chat.open) return
    if (rematch !== null && rematch !== before.rematch) void navigate(`/match/${rematch}`, { state: coming(me.id) })
    else if (closed && !before.closed) {
      toast.show(t('match.closedByOther'))
      void navigate('/')
    }
    followed.current = { closed, rematch }
  }, [known, over, closed, rematch, busyAction, chat.open, me.id, navigate, toast, t])

  useEffect(() => {
    if (!event) return
    const timer = setTimeout(() => setEvent(null), event.legWon ? 3200 : 1400)
    return () => clearTimeout(timer)
  }, [event])

  const handleScore = useCallback(
    (visit: VisitInput) => {
      try {
        const beforeLegs = view.state?.legs.length ?? 0
        const nextState = session.score(visit)
        setTakenBack([])
        setPreview(null)
        // The keys may be gone before they can say so themselves.
        setEntering(false)
        if (nextState.status !== 'live' || !view.match) return
        const last = nextState.visits.at(-1)
        if (nextState.legs.length > beforeLegs) {
          const won = nextState.legs[nextState.legs.length - 1]
          const name = sideDisplayName(view.match.meta.sides[won.winner])
          setEvent({ legWon: t('match.legWon', { name, leg: won.leg }) })
        } else if (last?.finish) {
          const { side } = last
          setEvent({ legWon: t('match.placed', { name: sideDisplayName(view.match.meta.sides[side]), place: formatPlace(nextState.sides[side].place) }) })
        } else if (last?.bust) {
          setEvent({ bustSide: last.side })
        } else {
          setEvent(null)
        }
      } catch (err) {
        toast.show(errorText(err), 'danger')
      }
    },
    [session, toast, view.state, view.match, t],
  )

  /** How many visits go when the last one of a person is taken back. 0 if there is none. */
  const undoable = useMemo(() => (view.match ? undoSteps(view.match) : 0), [view.match])
  /** To be asked for before taking back. Ending a match early is not a visit, so that is not offered again. */
  const remember = useCallback(() => {
    if (!view.match) return () => undefined
    const all = effectiveVisits(eventsOf(view.match))
    const gone = all.slice(-undoable).flatMap(({ input }) => (input === 'stop' ? [] : [input]))
    const before = courseOf(all.slice(0, -undoable))
    return () => setTakenBack((prev) => (gone.length === undoable ? [...prev, { before, visits: gone }] : []))
  }, [view.match, undoable])
  const handleUndo = useCallback(() => {
    if (undoable === 0) return
    try {
      const keep = remember()
      session.undo(undoable)
      keep()
      setPreview(null)
      setEvent(null)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    }
  }, [session, toast, undoable, remember])

  const again = takenBack.at(-1)
  // Another device may have corrected something since. Then it is another match that the visit would go into.
  const fits = useMemo(
    () => view.match !== null && again !== undefined && again.before === courseOf(effectiveVisits(eventsOf(view.match))),
    [view.match, again],
  )
  const redo = useMemo(() => {
    if (!again || !fits) return undefined
    const [first] = again.visits
    return {
      visit: first.kind === 'darts' ? first.darts.map(dartShort).join(' ') : first.bust ? t('match.bust') : String(first.total),
      onRedo: () => {
        try {
          for (const visit of again.visits) session.score(visit)
          setTakenBack((prev) => prev.slice(0, -1))
          setPreview(null)
        } catch (err) {
          setTakenBack([])
          toast.show(errorText(err), 'danger')
        }
      },
    }
  }, [again, fits, session, toast, t])

  const handleStop = () => {
    setMenuOpen(false)
    if (entering) return toast.show(t('match.finishVisitFirst'))
    try {
      session.endPlaces()
      setPreview(null)
      setEvent(null)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    }
  }

  const handleAmend = useCallback(
    (eventId: string, visit: VisitInput) => {
      session.amend(eventId, visit)
      setTakenBack([])
      setPreview(null)
      setAmended((n) => n + 1)
      setEvent(null)
      toast.show(t('common.saved'), 'primary')
    },
    [session, toast, t],
  )

  const throwerSide = view.state?.throwerSide ?? null
  const scoring = useMemo(
    () => (view.match && view.state && throwerSide !== null ? scoringOf(view.match.meta.config, view.state.sides[throwerSide]) : null),
    [view.match, view.state, throwerSide],
  )
  /** The sum instead of single darts only says enough where every field counts. */
  const twoInputs = scoring !== null

  // Keyboard: Ctrl/Cmd+Z or U takes the last visit back, E changes between sum and single darts.
  useEffect(() => {
    const canScoreNow = view.canScore && view.state?.status === 'live'
    const onKeyDown = (e: KeyboardEvent) => {
      // During a visit the backspace key takes back, dart by dart.
      if (!canScoreNow || entering) return
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (document.querySelector('[role="dialog"]')) return

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoable > 0) {
          e.preventDefault()
          handleUndo()
        }
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key.toLowerCase() === 'u' && undoable > 0) {
          e.preventDefault()
          handleUndo()
        } else if (e.key.toLowerCase() === 'e' && twoInputs) {
          e.preventDefault()
          setInputMode((m) => (m === 'quick' ? 'detailed' : 'quick'))
          setPreview(null)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [view.canScore, view.state?.status, undoable, twoInputs, handleUndo, entering])

  /** In a match where everybody enters their own visits. */
  const act = async (action: () => Promise<unknown>) => {
    setBusyAction(true)
    try {
      await action()
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusyAction(false)
    }
  }
  const handleEnterForOthers = () => act(async () => {
    if (!(await session.enterForOthers())) toast.show(t('match.playedOn'))
  })
  const handleTakeBack = () => act(async () => {
    setEvent(null)
    const keep = remember()
    if (await session.takeBack(undoable)) keep()
    else toast.show(t('match.playedOn'))
  })

  const handleAnswer = (consent: Exclude<Consent, 'pending'>) => act(async () => {
    await session.answer(consent)
    if (consent === 'accepted') return
    void queries.invalidateQueries({ queryKey: ['matches'] })
    navigate('/')
  })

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

  const bots = useMemo(() => (view.match ? botsIn(view.match) : new Map<string, number | 'ghost'>()), [view.match])

  const handleRematch = async () => {
    if (!view.match) return
    setBusyAction(true)
    try {
      const begun = view.match.meta.rematch
      if (begun) {
        // It may have been given up without this device learning of it. Without a connection that stays open.
        const next = await api.match(begun).catch((error) => (error instanceof ApiError && error.status === 404 ? null : undefined))
        if (next === undefined || (next && next.status !== 'aborted')) return navigate(`/match/${begun}`, { state: coming(me.id) })
      }
      let ghost: Ghost | null = null
      if ([...bots.values()].includes('ghost')) {
        // Always the legs of whoever starts the match, as they are now: the others may belong to somebody
        // else or may have been deleted. Without any, the setup says what is missing. What was chosen by
        // hand stays, as long as it is the choice of the same person and there still are legs at all.
        const all = await queries.fetchQuery({ ...ghostsQuery, staleTime: 0 })
        const before = view.match.ghost
        const now = ghostOf(ghostRules(all, view.match.meta.config), before?.kind ?? 'random')
        const own = now && before?.kind === 'chosen' && view.match.meta.createdBy === me.id ? before : now
        if (!own) return navigate('/play')
        ghost = nextGhost(own, view.state?.legs.length ?? 0)
      }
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
        ghost,
        remote: view.match.meta.remote,
        rematchOf: id,
      })
      navigate(`/match/${nextId}`, { state: coming(me.id) })
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusyAction(false)
    }
  }

  const thrower = view.state?.status === 'live' ? view.state.thrower : null
  const bot = thrower === null ? undefined : bots.get(thrower)
  const thrownForIt = useMemo<BotVisit | null>(() => {
    if (!view.match || !view.state || !view.canScore || bot === undefined) return null
    if (bot === 'ghost') {
      const next = ghostVisit(view.match.meta.config, view.match.ghost, view.state)
      if (!next) return null
      const { visit, date } = next
      return { visit, note: date ? t(visit.kind === 'total' ? 'ghost.fromSum' : 'ghost.from', { date: fmtDate(date) }) : undefined }
    }
    const darts = botVisit(view.match.meta, eventsOf(view.match), view.state, bot)
    return { visit: { kind: 'darts', darts: darts.map((d) => d.code) }, at: darts.map((d) => d.at) }
  }, [view.match, view.state, view.canScore, bot, t])

  const participantNames = useMemo(() => {
    const map = new Map<string, string>()
    if (!view.match) return map
    for (const s of view.match.meta.sides) {
      for (const m of s.members) map.set(m.id, m.name)
    }
    return map
  }, [view.match])

  const turn = view.state ? `${view.state.set}-${view.state.leg}-${view.state.visits.length}` : ''
  const handlePreview = useCallback(
    (points: number | null, dartsLeft = 3, opened?: boolean) => setPreview({ turn, points, dartsLeft, opened }),
    [turn],
  )
  const handleDartsPreview = useCallback(
    (darts: DartCode[]) => setPreview({ turn, points: null, dartsLeft: 3 - darts.length, darts }),
    [turn],
  )
  // An update of the app waits for the visit, but not for one that another device has taken over.
  useEffect(() => {
    setVisitInProgress(entering && view.canScore)
  }, [entering, view.canScore, setVisitInProgress])
  const current = view.canScore && preview?.turn === turn ? preview : null
  const counted = current?.points ?? null
  const previewPoints =
    counted === null || !scoring ? null : scoring.collected === undefined ? counted : scoring.collected + scoring.before - counted

  const switchInput = (mode: 'quick' | 'detailed') => {
    if (entering) return toast.show(t('match.finishVisitFirst'))
    setInputMode(mode)
    setPreview(null)
  }
  // A correction can change what the darts in hand mean, up to a leg that is over before them.
  const startAmend = (visit: VisitRecord) => {
    if (entering) return toast.show(t('match.finishVisitFirst'))
    setHistoryOpen(false)
    setAmending(visit)
  }
  // Each dart changes what the next one should be, so marks, points and lives do not wait for the end of the visit.
  const dartsInHand = current?.darts
  const shownSides = useMemo(
    () =>
      view.match && view.state && dartsInHand?.length
        ? sidesAfter(view.match.meta, eventsOf(view.match), view.state, dartsInHand)
        : undefined,
    [view.match, view.state, dartsInHand],
  )
  const otherInput = inputMode === 'quick' ? 'detailed' : 'quick'
  const otherInputLabel = t(otherInput === 'quick' ? 'match.switchToQuick' : 'match.switchToDetailed')

  const route = useCheckoutRoute(
    view.match?.meta,
    view.state,
    current,
    bot === undefined ? me.settings.preferredDoubles : NO_DOUBLES,
  )

  if (view.phase === 'loading') {
    return (
      <div className="match match-waiting">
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
        <ErrorState message={t('errors.offline')} onRetry={() => session.retry()} />
        <Button variant="ghost" onClick={() => navigate('/')}>
          {t('match.backHome')}
        </Button>
      </div>
    )
  }

  const { match, state } = view
  const meta = match.meta
  // Then the number of rounds stands there already.
  const countsRounds = isDecidedByPoints(meta.config) && ['shanghai', 'highscore', 'targets'].includes(meta.config.mode)
  const isCricket = meta.config.mode === 'cricket'
  const isAborted = meta.status === 'aborted'
  const isFinished = state.status === 'finished'
  const isLive = !isAborted && !isFinished
  // The match has never begun because somebody did not want to. Whoever said so knows.
  const declined = isAborted && meta.remote && meta.version === 0
    ? meta.sides.flatMap((s) => s.members).find((m) => m.consent === 'declined' && m.playerId !== me.playerId)
    : undefined

  const syncLabel = {
    synced: t('match.syncSynced'),
    pending: t('match.syncPending'),
    offline: t('match.syncOffline'),
    conflict: t('match.syncConflict'),
  }[view.sync]

  const canUndo = view.canScore && undoable > 0
  const conflict = match.conflict
  const offline = sessionState.status === 'ready' && sessionState.offline
  // Who only enters their own visits neither ends the match for everybody nor shows it to strangers.
  const mayHost = meta.permissions.manage || meta.scorekeepers.includes(me.id)

  // Nobody throws before all of them are there. The keys stay where they will be.
  const waitsForOthers = isLive && meta.waiting === true
  // While a bot throws, the keys stay where they are without doing anything. So nothing moves.
  const locked = thrownForIt !== null
  // The same while somebody else enters on another device.
  const waiting = isLive && view.turn !== null && !view.canScore && !view.otherTab && conflict === null
  const idle = locked || waiting || waitsForOthers
  const throwing = meta.sides.flatMap((s) => s.members).find((m) => m.id === state.thrower)
  // Every account decides for itself. For a guest that is whoever enters. What somebody else has chosen is not known
  // before the match is on the server.
  const own = me.settings.confirmVisits ?? 'always'
  const wanted = throwing?.type === 'user' && throwing.playerId !== me.playerId ? throwing.confirm !== false : own === 'always' || (own === 'remote' && meta.remote)
  const wantsConfirm = entering ? confirming : wanted
  if (confirming !== wantsConfirm) setConfirming(wantsConfirm)
  const entry = {
    canUndo,
    redo,
    disabled: idle,
    confirm: wantsConfirm && !idle ? (visit: VisitInput) => endingOf(meta, eventsOf(match), state, visit) : undefined,
    onCommit: handleScore,
    onUndo: handleUndo,
    onBusyChange: idle ? undefined : setEntering,
  }
  const forDarts = { ...entry, onBoard, onSwitch: setOnBoard, meta, events: eventsOf(match), onPreviewChange: idle ? undefined : handleDartsPreview }
  const input =
    isLive && (view.canScore || waiting || waitsForOthers) && state.thrower ? (
      scoring ? (
        inputMode === 'quick' ? (
          <QuickKeypad
            key={turn}
            participant={state.thrower}
            before={scoring.before}
            opened={scoring.opened}
            config={scoring.rules}
            collected={scoring.collected}
            {...entry}
          />
        ) : (
          <DetailedInput
            key={turn}
            participant={state.thrower}
            before={scoring.before}
            opened={scoring.opened}
            config={scoring.rules}
            collected={scoring.collected}
            {...entry}
            onBoard={onBoard}
            onSwitch={setOnBoard}
            route={route}
            onPreviewChange={idle ? undefined : handlePreview}
          />
        )
      ) : isCricket ? (
        <CricketInput key={turn} participant={state.thrower} {...forDarts} />
      ) : (
        <TargetInput key={turn} participant={state.thrower} state={state} {...forDarts} />
      )
    ) : null
  const throwerName = participantNames.get(state.thrower ?? '') ?? ''
  // What bots have thrown since goes with it, see undoSteps.
  const lastVisit = undoable > 0 ? state.visits.at(-undoable)?.participant : undefined
  const ownLast = meta.sides.some((s) => s.members.some((m) =>
    m.id === lastVisit && (m.type === 'guest' ? meta.createdBy === me.id : m.playerId === me.playerId)))
  const showBotDarts = (darts: DartCode[]) => {
    if (!scoring) return handleDartsPreview(darts)
    const { points, opened } = previewX01Darts(scoring.before, scoring.opened, darts, scoring.rules)
    handlePreview(points, Math.max(1, 3 - darts.length), opened)
  }
  const dialogOpen = menuOpen || historyOpen || statsOpen || guideOpen || abortOpen || scorekeepersOpen || boardOpen || chat.open || amending !== null
  const active = state.throwerSide === null ? null : state.sides[state.throwerSide]
  const aims = aimsOf(meta.config, state, [])

  const visits = (
    <VisitSheet meta={meta} visits={latestVisits(state)} onSelectVisit={view.canScore ? startAmend : undefined} fixed={bots} />
  )
  // The latest leg first, the earlier ones to correct something after all.
  const legs = historyOpen ? visitsByLeg(state.visits).reverse() : []
  const canSwitchInput = isLive && twoInputs && view.canScore

  return (
    <div className={`match match-${layout}`}>
      <header className="match-bar">
        <Button variant="ghost" iconOnly aria-label={t('match.leaveMatch')} onClick={() => navigate('/')}>
          <IconChevronLeft size={24} />
        </Button>

        {event?.legWon ? (
          <div className="match-event" role="status">
            {event.legWon}
          </div>
        ) : (
          <div className="match-title">
            <h1 className="match-name">{formatModeShort(meta.config)}</h1>
            <span className="muted truncate">
              {isLive ? matchProgress(meta.config, state) : null}
            </span>
            {isFinished && me.demo ? <Tag tone="warning">{t('nav.demo')}</Tag> : null}
            {layout !== 'phone' && !countsRounds ? <span className="match-rules truncate">{formatRules(meta.config)}</span> : null}
          </div>
        )}

        <div className="match-tools">
          {/* All is well most of the time, and that needs no word. */}
          {view.sync === 'synced' ? (
            <span className="sr-only">{syncLabel}</span>
          ) : (
            <Tag tone={view.sync === 'conflict' ? 'danger' : view.sync === 'offline' ? 'warning' : 'neutral'}>{syncLabel}</Tag>
          )}

          {canSwitchInput && layout !== 'phone' ? (
            <SegmentedControl
              ariaLabel={t('match.inputMode')}
              value={inputMode}
              onChange={switchInput}
              options={[
                { value: 'quick', label: t('match.quickMode') },
                { value: 'detailed', label: t('match.detailedMode') },
              ]}
            />
          ) : null}

          {canSwitchInput && layout === 'phone' ? (
            <Button variant="ghost" iconOnly aria-label={otherInputLabel} title={otherInputLabel} onClick={() => switchInput(otherInput)}>
              {otherInput === 'quick' ? <IconKeypad size={22} /> : <IconDart size={22} />}
            </Button>
          ) : null}

          {meta.remote && match.create === null ? <ChatButton chat={chat} /> : null}

          {layout === 'phone' && isLive && !waitsForOthers ? (
            <Button variant="ghost" iconOnly aria-label={t('match.history')} onClick={() => setHistoryOpen(true)}>
              <IconHistory size={22} />
            </Button>
          ) : null}

          {isLive && !waitsForOthers ? (
            <Button variant="ghost" iconOnly aria-label={t('match.menu')} onClick={() => setMenuOpen(true)}>
              <IconMore size={22} />
            </Button>
          ) : null}
        </div>
      </header>

      {view.storageFailed || view.otherTab || (!view.canScore && isLive && !waiting && !waitsForOthers) ? (
        <div className="match-notices">
          {view.storageFailed ? (
            <Notice tone="danger" role="alert">
              <span>{t('match.storageFailed')}</span>
            </Notice>
          ) : null}

          {view.otherTab ? (
            <Notice tone="warning">
              <span>{t('match.otherTabNotice')}</span>
            </Notice>
          ) : !view.canScore && isLive && !waiting && !waitsForOthers ? (
            <Notice>
              <span>
                <span className="strong">{t('match.readOnlyBanner')}</span>{' '}
                {meta.controllerName ? <span className="muted">{t('match.controlledBy', { name: meta.controllerName })}</span> : null}
              </span>
              {view.canClaim ? (
                <Button variant="primary" size="sm" disabled={busyAction || offline} onClick={handleClaim}>
                  {busyAction ? t('match.takingOver') : t('match.takeOver')}
                </Button>
              ) : null}
            </Notice>
          ) : null}
        </div>
      ) : null}

      {isAborted ? (
        <div className="page">
          <EmptyState
            title={declined ? t('invite.declinedBy', { name: declined.name }) : t('match.abortedTitle')}
            action={
              <div className="row">
                {declined ? (
                  <Button variant="primary" onClick={() => navigate('/play')}>
                    {t('invite.again')}
                  </Button>
                ) : null}
                <Button variant={declined ? 'secondary' : 'primary'} onClick={() => navigate('/')}>
                  {t('match.backHome')}
                </Button>
              </div>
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
          onBackHome={() => {
            if (ownConsent !== undefined) void session.close()
            navigate('/')
          }}
          onTournament={meta.tournament ? () => navigate(`/tournaments/${meta.tournament!.id}`) : undefined}
          rematchBusy={busyAction}
          rematchBegun={Boolean(view.match.meta.rematch)}
          saved={view.sync === 'synced'}
        >
          <ChatSection match={id} remote={meta.remote} offline={offline} />
        </MatchSummary>
      ) : (
        <>
        <p className="sr-only" aria-live="polite">
          {t('match.throws', { name: participantNames.get(state.thrower ?? '') ?? '' })}
          {active && !isCricket ? `, ${pointsLabel(meta.config)} ${active.task?.rest ?? active.points}` : null}
          {aims.length > 0 ? `, ${t('modes.target')} ${aims.map(targetLabel).join(', ')}` : null}
        </p>
        <div className={`stage stage-${meta.config.mode} ${meta.sides.length > 2 ? 'stage-many' : ''} ${meta.sides.length > 5 ? 'stage-crowd' : ''} ${input ? '' : 'stage-watch'}`}>
          <div className="stage-board">
            <Scoreboard meta={meta} state={state} sides={shownSides} previewPoints={previewPoints} darts={dartsInHand} route={route} bustSide={event?.bustSide} />
            {!isCricket ? null : <CricketMarks meta={meta} state={state} sides={shownSides} />}
          </div>

          {layout !== 'phone' || !input ? (
            <div className="stage-more">
              <section className="stage-visits" aria-label={t('match.history')}>
                {visits}
              </section>
              {layout !== 'phone' ? (
                <section className="stage-stats" aria-label={t('match.summary')}>
                  <Comparison meta={meta} state={state} />
                </section>
              ) : null}
            </div>
          ) : null}

          {input && thrownForIt && state.thrower ? (
            <div className="stage-input stage-bot">
              <div className="bot-keys" inert>
                {input}
              </div>
              <BotInput
                key={`${turn}-${amended}`}
                name={participantNames.get(state.thrower) ?? ''}
                visit={thrownForIt}
                paused={dialogOpen}
                canUndo={canUndo}
                onShow={showBotDarts}
                onCommit={(visit) => handleScore({ ...visit, participant: state.thrower! })}
                onUndo={handleUndo}
              />
            </div>
          ) : input && waitsForOthers ? (
            <div className="stage-input stage-bot">
              <div className="bot-keys" inert>
                {input}
              </div>
              <InvitePanel
                meta={meta}
                invited={invited}
                mayWithdraw={mayHost}
                busy={busyAction}
                onAnswer={(consent) => void handleAnswer(consent)}
                onWithdraw={() => void handleAbort()}
              />
            </div>
          ) : input && waiting ? (
            <div className="stage-input stage-bot">
              <div className="bot-keys" inert>
                {input}
              </div>
              <div className={`turn-wait ${view.turn === 'own' ? 'turn-wait-own' : ''}`}>
                <p className="turn-wait-title" role="status">
                  {view.turn === 'own' ? t('match.ownTurn') : t('match.othersTurn', { name: throwerName })}
                </p>
                {view.turn === 'other' && ownLast ? (
                  <Button disabled={busyAction} onClick={() => void handleTakeBack()}>
                    <IconUndo size={20} />
                    {t('match.takeBack')}
                  </Button>
                ) : null}
                <Button variant="ghost" disabled={busyAction} onClick={() => void handleEnterForOthers()}>
                  {view.turn === 'own' ? t('match.enterHere') : t('match.enterFor', { name: throwerName })}
                </Button>
              </div>
            </div>
          ) : input ? (
            <div className="stage-input">{input}</div>
          ) : null}
        </div>
        </>
      )}

      {input && layout === 'desktop' ? (
        <p className="match-keys" style={waiting || waitsForOthers ? { visibility: 'hidden' } : undefined}>
          {t(isCricket ? 'match.shortcutsCricket' : !twoInputs ? 'modes.shortcuts' : inputMode === 'quick' ? 'match.shortcutsQuick' : 'match.shortcutsDetailed')}
        </p>
      ) : null}

      <Modal open={historyOpen} title={t('match.history')} onClose={() => setHistoryOpen(false)}>
        {view.canScore && state.visits.length > 0 ? <p className="muted small">{t('match.tapToAmend')}</p> : null}
        {legs.map((leg) => (
          <div key={`${leg.set}-${leg.leg}`}>
            {legs.length > 1 ? (
              <h3 className="visits-leg">
                {meta.config.format.sets > 1 ? t('match.setLeg', { set: leg.set, leg: leg.leg }) : t('match.leg', { leg: leg.leg })}
              </h3>
            ) : null}
            <VisitSheet
              meta={meta}
              visits={leg.visits}
              onSelectVisit={view.canScore ? startAmend : undefined}
              fixed={bots}
            />
          </div>
        ))}
        {legs.length === 0 ? <p className="muted">{t('match.noVisits')}</p> : null}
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
        <p className="muted">{formatRules(meta.config)}</p>
        <Block className="block-rows">
          <button
            type="button"
            className="menu-row"
            onClick={() => {
              setMenuOpen(false)
              setStatsOpen(true)
            }}
          >
            {t('match.summary')}
            <IconChevronRight size={18} />
          </button>
          <button
            type="button"
            className="menu-row"
            onClick={() => {
              setMenuOpen(false)
              setGuideOpen(true)
            }}
          >
            {t('guide.open')}
            <IconChevronRight size={18} />
          </button>
          <CallerToggle id="match-caller" />
          {layout !== 'phone' ? (
            <button
              type="button"
              className="menu-row"
              onClick={() => {
                setMenuOpen(false)
                setHistoryOpen(true)
              }}
            >
              {t('match.history')}
              <IconChevronRight size={18} />
            </button>
          ) : null}
          {mayHost && !offline && match.create === null ? (
            <button
              type="button"
              className="menu-row"
              onClick={() => {
                setMenuOpen(false)
                setBoardOpen(true)
              }}
            >
              {t('codes.boardTitle')}
              <IconChevronRight size={18} />
            </button>
          ) : null}
          {meta.permissions.manage && !offline && match.create === null ? (
            <button
              type="button"
              className="menu-row"
              onClick={() => {
                setMenuOpen(false)
                setScorekeepersOpen(true)
              }}
            >
              {t('match.scorekeepers')}
              <IconChevronRight size={18} />
            </button>
          ) : null}
          {view.canScore && state.sides.some((s) => s.place) ? (
            <button type="button" className="menu-row" onClick={handleStop}>
              {t('match.stopPlaces')}
            </button>
          ) : null}
          {view.canScore && mayHost ? (
            <button
              type="button"
              className="menu-row menu-row-danger"
              onClick={() => {
                setMenuOpen(false)
                setAbortOpen(true)
              }}
            >
              {t('match.abortMatch')}
            </button>
          ) : null}
        </Block>
      </Modal>

      <GuideDialog
        guide={guideOf(meta.config)}
        name={meta.config.mode === 'checkout' ? t(`modes.${meta.config.program}`) : modeName(meta.config.mode)}
        solo={meta.sides.length === 1}
        places={meta.config.format.places === true}
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
      />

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

      <ChatDialog chat={chat} mayWrite={meta.permissions.score && !offline} />

      <ShareBoardDialog matchId={meta.id} open={boardOpen} onClose={() => setBoardOpen(false)} />

      {/* Scorekeepers Dialog */}
      <ScorekeepersModal
        open={scorekeepersOpen}
        matchId={meta.id}
        initialIds={meta.scorekeepers}
        onSaved={(meta) => session.setScorekeepers(meta)}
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
            <Notice tone="danger">
              <span>
                {match.outbox.length > 0
                  ? t('match.conflictLoss', { count: match.outbox.length })
                  : t('match.conflictNoLoss')}
              </span>
            </Notice>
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
  onSaved,
  onClose,
}: {
  open: boolean
  matchId: string
  initialIds: number[]
  onSaved: (meta: MatchMeta) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal open={open} title={t('match.scorekeepers')} onClose={onClose}>
      {open ? (
        <ScorekeepersForm
          matchId={matchId}
          initialIds={initialIds}
          onSaved={onSaved}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  )
}

function ScorekeepersForm({
  matchId,
  initialIds,
  onSaved,
  onClose,
}: {
  matchId: string
  initialIds: number[]
  onSaved: (meta: MatchMeta) => void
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
      onSaved(await api.setScorekeepers(matchId, selected))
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
      <p className="muted">
        {t('match.scorekeepersHint')}
      </p>
      {users.length === 0 ? (
        <p className="muted">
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
      <div className="form-actions">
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

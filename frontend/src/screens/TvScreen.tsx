import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'
import type { BoardMatch, StoredEvent } from '../api/types'
import { usePwaUpdate } from '../app/pwaContext'
import { CallerToggle } from '../caller/CallerToggle'
import { useCaller, useCallerSetting } from '../caller/useCaller'
import { bestResult, replay } from '../engine'
import { useBoard } from '../match/board'
import { engineSides } from '../match/localMatch'
import { BrandMark, IconExpand, IconSpeaker } from '../ui/icons'
import { Modal } from '../ui/Modal'
import { formatModeShort, formatRules, sideDisplayName } from '../ui/matchHelpers'
import { formatPlace, formatResult, isDecidedByPoints, matchProgress, resultLabel, sideResult, visitResult } from '../ui/modes'
import { Block, Button, LoadingState, Notice, Tag } from '../ui/primitives'
import { useWakeLock } from '../ui/useWakeLock'
import { codeInHash } from './codes/code'
import { CodeForm } from './codes/CodeForm'
import { CricketMarks } from './match/CricketView'
import { Scoreboard, useCheckoutRoute } from './match/Scoreboard'
import { Comparison } from './stats/Comparison'
import './Auth.css'
import './match/MatchScreen.css'
import './TvScreen.css'

const NO_DOUBLES: number[] = []
const CODE_LENGTH = 8

/** The score for a whole room. It needs a code but no account, and nothing on it can be operated. */
export function TvScreen() {
  const { hash } = useLocation()
  const code = codeInHash(hash)
  const { updateReady, triggerUpdate } = usePwaUpdate()

  // Nobody stands at the television to confirm a new version, and there is no input to lose.
  useEffect(() => {
    if (updateReady) void triggerUpdate()
  }, [updateReady, triggerUpdate])

  if (!code) return <Entry />
  return code.length === CODE_LENGTH ? <Board key={code} code={code} /> : <Entry ended />
}

function Entry({ ended = false }: { ended?: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <main className="auth-page tv-entry">
      <div className="auth-card">
        <div className="auth-brand">
          <BrandMark size={44} />
          <h1 className="auth-brand-name">{t('common.appName')}</h1>
        </div>
        {ended ? (
          <Notice role="alert">
            <span>{t('codes.boardEnded')}</span>
          </Notice>
        ) : null}
        <Block className="stack">
          <p className="muted">{t('codes.tvDesc')}</p>
          <CodeForm submit={t('codes.tvShow')} length={CODE_LENGTH} onCode={(code) => navigate(`/tv#${code}`, { replace: true })} />
        </Block>
        <Link to="/" className="btn btn-ghost btn-full">
          {t('auth.backToSignIn')}
        </Link>
      </div>
    </main>
  )
}

function Board({ code }: { code: string }) {
  const { t } = useTranslation()
  const { phase, view, offline } = useBoard(code)
  if (phase === 'ended') return <Entry ended />
  return (
    <>
      {view || !offline ? <KeepOn /> : null}
      {view?.match ? (
        <Live match={view.match} events={view.events} offline={offline} />
      ) : (
        <div className="tv tv-waiting">
          <BrandMark size={72} />
          {phase === 'loading' && !offline ? <LoadingState /> : <p role="status">{t(offline ? 'errors.offline' : 'codes.waitingForMatch')}</p>}
        </div>
      )}
    </>
  )
}

/** The screen neither sleeps nor scrolls, for as long as there is something to show. */
function KeepOn() {
  useWakeLock()
  useEffect(() => {
    document.documentElement.classList.add('match-lock')
    return () => document.documentElement.classList.remove('match-lock')
  }, [])
  return null
}

function Live({ match, events, offline }: { match: BoardMatch; events: StoredEvent[]; offline: boolean }) {
  const { t } = useTranslation()
  const { config, sides } = match
  const state = useMemo(() => replay(config, engineSides({ sides }), events), [config, sides, events])
  const route = useCheckoutRoute(match, state, null, NO_DOUBLES)
  useCaller(match, state)
  const cricket = config.mode === 'cricket'
  const finished = state.status === 'finished'

  const nameOf = (id: string | null) => sides.flatMap((s) => s.members).find((m) => m.id === id)?.name ?? ''
  const last = state.visits.at(-1)
  const withoutPoints = config.mode === 'cricket' && config.variant === 'noscore'
  // Alone it is the same result as on the phone: around the clock the darts count, not the targets.
  const own = finished && sides.length === 1 && isDecidedByPoints(config) ? bestResult(config, engineSides(match), state, 0) : null

  // Until the next leg begins, the one just won is the news.
  const won = state.legs.at(-1)
  const between = !finished && won && !state.visits.some((v) => v.set === state.set && v.leg === state.leg)
  const news = finished
    ? state.winner === null || sides.length === 1 ? t('match.matchFinished') : t('match.matchWon', { name: sideDisplayName(sides[state.winner]) })
    : between ? t('match.legWon', { name: sideDisplayName(sides[won.winner]), leg: won.leg }) : null

  return (
    <div className="tv">
      <header className="tv-bar">
        <BrandMark size={40} />
        <span className="strong">{formatModeShort(config)}</span>
        <span className="tv-progress truncate">{finished ? formatRules(config) : matchProgress(config, state)}</span>
        {news ? <span className="tv-news truncate" role="status">{news}</span> : null}
        {offline ? <Tag tone="warning">{t('common.offline')}</Tag> : null}
        <CallerButton />
        <FullscreenButton />
      </header>
      {finished ? (
        <div className="tv-end">
          <ol className="tv-result">
            {state.sides.map((side, i) => (
              <li key={i} className={i === state.winner ? 'panel-active' : undefined}>
                <span className="truncate">{sideDisplayName(sides[i])}</span>
                <span className="fig">{config.format.places ? formatPlace(side.place) : own !== null ? `${formatResult(config, own)} ${resultLabel(config)}` : sideResult(config, side, false)}</span>
              </li>
            ))}
          </ol>
          {sides.length <= 2 ? <Comparison meta={match} state={state} /> : null}
        </div>
      ) : (
        <>
        <p className="sr-only" aria-live="polite">
          {last ? `${nameOf(last.participant)}: ${visitResult(config, last)}. ` : null}
          {withoutPoints ? null : `${sides.map((side, i) => `${sideDisplayName(side)} ${state.sides[i].task?.rest ?? state.sides[i].points}`).join(', ')}. `}
          {`${t('match.throws', { name: nameOf(state.thrower) })}`}
        </p>
        <div className={`stage tv-stage stage-${config.mode} ${sides.length > 2 ? 'stage-many' : ''}`}>
          <div className="stage-board">
            <Scoreboard meta={match} state={state} route={route} />
            {cricket ? <CricketMarks meta={match} state={state} /> : null}
          </div>
        </div>
        </>
      )}
    </div>
  )
}

function CallerButton() {
  const { t } = useTranslation()
  const { enabled, available } = useCallerSetting()
  const [open, setOpen] = useState(false)
  if (!available) return null
  return (
    <>
      <Button variant="ghost" iconOnly aria-label={t('caller.title')} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <IconSpeaker size={24} off={!enabled} />
      </Button>
      <Modal open={open} title={t('caller.title')} onClose={() => setOpen(false)}>
        <Block className="block-rows">
          <CallerToggle id="tv-caller" />
        </Block>
      </Modal>
    </>
  )
}

function FullscreenButton() {
  const { t } = useTranslation()
  const [full, setFull] = useState(() => document.fullscreenElement !== null)
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  if (full || !document.fullscreenEnabled) return null
  return (
    <Button variant="ghost" iconOnly aria-label={t('codes.fullscreen')} onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}>
      <IconExpand size={24} />
    </Button>
  )
}

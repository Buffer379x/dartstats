import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { ScoreMeta } from '../../api/types'
import { suggestCheckouts, summarizeSides, type DartCode, type MatchState, type VisitRecord } from '../../engine'
import { dartShort, fmtDec, fmtPct } from '../../ui/format'
import { sideDisplayName } from '../../ui/matchHelpers'
import { formatPlace, formatResult, isDecidedByPoints, pointsLabel, resultLabel, targetLabel, visitResult } from '../../ui/modes'
import { aimsOf, scoringOf } from './visitLogic'

interface ScoreboardProps {
  meta: ScoreMeta
  state: MatchState
  /** Rest or points of the thrower while a visit is being entered. */
  previewPoints?: number | null
  /** Marks, points and lives while a visit is being entered. */
  sides?: MatchState['sides']
  /** The darts in hand, where every dart has a target. */
  darts?: readonly DartCode[]
  /** How to finish from here, for whoever is throwing. */
  route?: DartCode[]
  /** Side that has just gone bust. */
  bustSide?: number | null
}

/** The way out for the darts in hand, or nothing. */
export function useCheckoutRoute(
  meta: ScoreMeta | undefined,
  state: MatchState | null,
  preview: { points: number | null; dartsLeft: number; opened?: boolean } | null,
  preferredDoubles: number[],
): DartCode[] {
  return useMemo(() => {
    if (!meta || !state || state.status !== 'live' || state.throwerSide === null) return []
    const scoring = scoringOf(meta.config, state.sides[state.throwerSide])
    if (!scoring || scoring.collected !== undefined || !(preview?.opened ?? scoring.opened)) return []
    return suggestCheckouts(preview?.points ?? scoring.before, preview?.dartsLeft ?? 3, scoring.rules.out, { preferredDoubles, limit: 1 })[0] ?? []
  }, [meta, state, preview, preferredDoubles])
}

function lastVisitOf(state: MatchState, side: number): VisitRecord | undefined {
  return state.visits.findLast((v) => v.side === side && v.set === state.set && v.leg === state.leg)
}

const NO_DARTS: readonly DartCode[] = []

export function Scoreboard({ meta, state, previewPoints = null, sides: shown = state.sides, darts = NO_DARTS, route = [], bustSide = null }: ScoreboardProps) {
  const { t } = useTranslation()
  const { config } = meta
  const figures: 'average' | 'marks' | 'killer' | 'hits' =
    config.mode === 'cricket' ? 'marks' : config.mode === 'killer' ? 'killer' : ['x01', 'highscore', 'checkout'].includes(config.mode) ? 'average' : 'hits'
  const withoutPoints = meta.config.mode === 'cricket' && meta.config.variant === 'noscore'
  const withSets = meta.config.format.sets > 1
  const withPlaces = config.format.places === true
  const summaries = useMemo(() => summarizeSides(state), [state])
  const activeRow = useRef<HTMLDivElement>(null)

  // With many players the list may be longer than the screen.
  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest' })
  }, [state.throwerSide])

  const aims = aimsOf(config, state, darts)
  const sides = meta.sides.map((side, index) => {
    const active = state.throwerSide === index
    const last = lastVisitOf(state, index)
    const throwing = side.members.length > 1 && active ? side.members.find((m) => m.id === state.thrower)?.name : undefined
    const { task, points } = shown[index]
    const { average, marksPerRound, marks, darts: thrown } = summaries[index]
    return {
      index,
      active,
      bust: bustSide === index,
      out: config.mode === 'killer' && points === 0,
      place: state.sides[index].place,
      // In a team the one who throws has to be read from the oche, the team can stand below.
      name: throwing ?? sideDisplayName(side),
      team: throwing ? sideDisplayName(side) : undefined,
      points: active && previewPoints !== null ? previewPoints : (task?.rest ?? points),
      legs: state.sides[index].legsWon,
      sets: state.sides[index].setsWon,
      average:
        config.mode === 'killer'
          ? `D${config.numbers[index]}`
          : figures === 'marks'
            ? fmtDec(marksPerRound, 2)
            : figures === 'hits'
              ? fmtPct(thrown > 0 ? (marks ?? 0) / thrown : null, 0)
              : fmtDec(average, 1),
      last: config.mode === 'killer' ? (shown[index].opened ? t('common.yes') : '–') : last ? visitResult(config, last) : '–',
      route: active ? route : [],
      aims: active ? aims : [],
    }
  })

  const teams = meta.sides.some((side) => side.members.length > 1)
  const averageLabel = t({ average: 'match.avgShort', marks: 'match.mprShort', killer: 'modes.number', hits: 'modes.hits' }[figures])
  const lastLabel = config.mode === 'killer' ? t('modes.killer') : t('match.lastVisit')
  const routeView = (darts: DartCode[]) => (
    <span className="checkout-route fig" aria-label={`${t('match.checkoutLabel')}: ${darts.map(dartShort).join(', ')}`}>
      {darts.map((dart, i) => (
        <span key={i}>{dartShort(dart)}</span>
      ))}
    </span>
  )

  const strip = (s: (typeof sides)[number]) =>
    s.route.length > 0 ? (
      routeView(s.route)
    ) : s.aims.length > 0 ? (
      <span className={`checkout-route ${s.aims.some((aim) => aim === 'D' || aim === 'T') ? 'route-word' : 'fig'}`}>
        <span className="sr-only">{t('modes.target')}: </span>
        {s.aims.map((aim) => (
          <span key={aim}>{targetLabel(aim)}</span>
        ))}
      </span>
    ) : null

  if (sides.length <= 2) {
    const longest = Math.max(...sides.map((s) => String(s.points).length))
    const digits = Math.max(longest, config.mode === 'x01' ? String(config.start).length : config.mode === 'killer' || config.mode === 'clock' ? 2 : 3)
    return (
      <div className={`board board-duel ${teams ? 'board-teams' : ''}`} style={{ '--digits': digits } as CSSProperties}>
        {sides.map((s) => (
          <div key={s.index} className={`panel ${s.active ? 'panel-active' : ''} ${s.bust ? 'panel-bust' : ''} ${s.out ? 'panel-out' : ''}`}>
            <div className="panel-head">
              <span className="panel-name truncate">
                {s.name}
                {s.active ? <span className="sr-only"> ({t('match.turn')})</span> : null}
              </span>
              {config.mode === 'checkout' ? (
                <span className="panel-legs">
                  <span>{resultLabel(config)}</span>
                  <span className="fig">{formatResult(config, state.sides[s.index].points)}</span>
                </span>
              ) : isDecidedByPoints(config) ? null : (
                <span className="panel-legs">
                  {withSets ? (
                    <>
                      <span>{t('match.setsShort')}</span>
                      <span className="fig">{s.sets}</span>
                    </>
                  ) : null}
                  <span>{withSets ? t('match.legsShort') : t('newMatch.legs')}</span>
                  <span className="fig">{s.legs}</span>
                </span>
              )}
            </div>
            {teams ? <span className="panel-team truncate">{s.team}</span> : null}
            {withoutPoints ? <div className="panel-score" /> : (
              <div className="panel-score fig" data-testid={`score-${s.index}`}>
                {s.points}
              </div>
            )}
            <div className="panel-foot">
              {strip(s) ?? (
                <>
                  <span>
                    {averageLabel} <b>{s.average}</b>
                  </span>
                  <span>
                    {lastLabel} <b>{s.last}</b>
                  </span>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="board board-table" role="table" aria-label={t('match.scoreboard')}>
      <div className="board-row board-row-head" role="row">
        <span role="columnheader">{t('newMatch.participants')}</span>
        <span role="columnheader">{averageLabel}</span>
        <span role="columnheader" className="board-last">{lastLabel}</span>
        <span role="columnheader">{withPlaces ? t('match.place') : isDecidedByPoints(config) ? '' : withSets ? `${t('match.setsShort')}/${t('match.legsShort')}` : t('newMatch.legs')}</span>
        <span role="columnheader">{withoutPoints ? '' : pointsLabel(config)}</span>
      </div>
      <div className="board-rows" role="rowgroup">
        {sides.map((s) => (
          <div
            key={s.index}
            ref={s.active ? activeRow : undefined}
            role="row"
            aria-current={s.active || undefined}
            className={`board-row ${s.active ? 'panel-active' : ''} ${s.bust ? 'panel-bust' : ''} ${s.out ? 'panel-out' : ''} ${s.place ? 'panel-placed' : ''}`}
          >
            <span className="board-name" role="cell">
              <span className="truncate">
                {s.name}
                {s.active ? <span className="sr-only"> ({t('match.turn')})</span> : null}
              </span>
              {s.team ? <span className="panel-team truncate">{s.team}</span> : null}
            </span>
            {s.route.length > 0 || s.aims.length > 0 ? (
              <span className="board-route" role="cell" aria-colspan={2}>
                {strip(s)}
              </span>
            ) : (
              <>
                <span className="board-num" role="cell">{s.average}</span>
                <span className="board-num board-last" role="cell">{s.last}</span>
              </>
            )}
            <span className="board-num board-place" role="cell">{withPlaces ? (s.place ? formatPlace(s.place) : '') : isDecidedByPoints(config) ? '' : withSets ? `${s.sets}/${s.legs}` : s.legs}</span>
            <span className="board-score fig" role="cell" data-testid={`score-${s.index}`}>
              {withoutPoints ? '' : s.points}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

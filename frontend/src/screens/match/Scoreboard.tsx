import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import { suggestCheckouts, summarizeSides, type DartCode, type MatchState, type VisitRecord } from '../../engine'
import { dartShort, fmtDec } from '../../ui/format'
import { sideDisplayName } from '../../ui/matchHelpers'

interface ScoreboardProps {
  meta: MatchMeta
  state: MatchState
  /** Remaining score of the thrower while a visit is being entered. */
  previewPoints?: number | null
  /** How to finish from here, for whoever is throwing. */
  route?: DartCode[]
  /** Side that has just gone bust. */
  bustSide?: number | null
}

/** The way out for the darts in hand, or nothing. */
export function useCheckoutRoute(
  meta: MatchMeta | undefined,
  state: MatchState | null,
  previewPoints: number | null,
  dartsLeft: number,
  preferredDoubles: number[],
): DartCode[] {
  return useMemo(() => {
    if (!meta || !state || meta.config.mode !== 'x01' || state.status !== 'live' || state.throwerSide === null) return []
    const side = state.sides[state.throwerSide]
    if (!side.opened) return []
    return suggestCheckouts(previewPoints ?? side.points, dartsLeft, meta.config.out, { preferredDoubles, limit: 1 })[0] ?? []
  }, [meta, state, previewPoints, dartsLeft, preferredDoubles])
}

function lastVisitOf(state: MatchState, side: number): VisitRecord | undefined {
  return state.visits.findLast((v) => v.side === side && v.set === state.set && v.leg === state.leg)
}

export function Scoreboard({ meta, state, previewPoints = null, route = [], bustSide = null }: ScoreboardProps) {
  const { t } = useTranslation()
  const isX01 = meta.config.mode === 'x01'
  const withoutPoints = meta.config.mode === 'cricket' && meta.config.variant === 'noscore'
  const withSets = meta.config.format.sets > 1
  const summaries = useMemo(() => summarizeSides(state), [state])
  const activeRow = useRef<HTMLDivElement>(null)

  // With many players the list may be longer than the screen.
  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest' })
  }, [state.throwerSide])

  const sides = meta.sides.map((side, index) => {
    const active = state.throwerSide === index
    const last = lastVisitOf(state, index)
    const throwing = side.members.length > 1 && active ? side.members.find((m) => m.id === state.thrower)?.name : undefined
    return {
      index,
      active,
      bust: bustSide === index,
      name: sideDisplayName(side),
      throwing,
      points: active && isX01 && previewPoints !== null ? previewPoints : state.sides[index].points,
      legs: state.sides[index].legsWon,
      sets: state.sides[index].setsWon,
      average: fmtDec(isX01 ? summaries[index].average : summaries[index].marksPerRound, isX01 ? 1 : 2),
      last: !last ? '–' : last.bust ? t('match.bust') : isX01 ? String(last.score) : t('history.marksTag', { count: last.marks ?? 0 }),
      route: active ? route : [],
    }
  })

  const averageLabel = isX01 ? t('match.avgShort') : t('match.mprShort')
  const routeView = (darts: DartCode[]) => (
    <span className="checkout-route fig" aria-label={`${t('match.checkoutLabel')}: ${darts.map(dartShort).join(', ')}`}>
      {darts.map((dart, i) => (
        <span key={i}>{dartShort(dart)}</span>
      ))}
    </span>
  )

  if (sides.length <= 2) {
    const digits = isX01 && meta.config.mode === 'x01' ? String(meta.config.start).length : 3
    return (
      <div className="board board-duel" style={{ '--digits': digits } as CSSProperties}>
        {sides.map((s) => (
          <div key={s.index} className={`panel ${s.active ? 'panel-active' : ''} ${s.bust ? 'panel-bust' : ''}`}>
            <div className="panel-head">
              <span className="panel-name truncate">{s.name}</span>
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
            </div>
            {s.throwing ? <span className="panel-throwing truncate">{t('match.throws', { name: s.throwing })}</span> : null}
            {withoutPoints ? <div className="panel-score" /> : (
              <div className="panel-score fig" data-testid={`score-${s.index}`}>
                {s.points}
              </div>
            )}
            <div className="panel-foot">
              {s.route.length > 0 ? (
                routeView(s.route)
              ) : (
                <>
                  <span>
                    {averageLabel} <b>{s.average}</b>
                  </span>
                  <span>
                    {t('match.lastVisit')} <b>{s.last}</b>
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
        <span role="columnheader">{t('match.lastVisit')}</span>
        <span role="columnheader">{withSets ? `${t('match.setsShort')}/${t('match.legsShort')}` : t('newMatch.legs')}</span>
        <span role="columnheader">{withoutPoints ? '' : isX01 ? t('match.rest') : t('match.cricketPoints')}</span>
      </div>
      <div className="board-rows" role="rowgroup">
        {sides.map((s) => (
          <div
            key={s.index}
            ref={s.active ? activeRow : undefined}
            role="row"
            aria-current={s.active || undefined}
            className={`board-row ${s.active ? 'panel-active' : ''} ${s.bust ? 'panel-bust' : ''}`}
          >
            <span className="board-name" role="cell">
              <span className="truncate">{s.name}</span>
              {s.throwing ? <span className="panel-throwing truncate">{t('match.throws', { name: s.throwing })}</span> : null}
            </span>
            {s.route.length > 0 ? (
              <span className="board-route" role="cell">
                {routeView(s.route)}
              </span>
            ) : (
              <>
                <span className="board-num" role="cell">{s.average}</span>
                <span className="board-num" role="cell">{s.last}</span>
              </>
            )}
            <span className="board-num" role="cell">{withSets ? `${s.sets}/${s.legs}` : s.legs}</span>
            <span className="board-score fig" role="cell" data-testid={`score-${s.index}`}>
              {withoutPoints ? '' : s.points}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

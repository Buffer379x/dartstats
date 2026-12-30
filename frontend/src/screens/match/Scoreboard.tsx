import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import {
  perThree,
  suggestCheckouts,
  type MatchState,
  type VisitRecord,
} from '../../engine'
import { fmtDec, formatDartLabel } from '../../ui/format'
import { useLayout } from '../../ui/layout'
import { sideDisplayName } from '../../ui/matchHelpers'

interface ScoreboardProps {
  meta: MatchMeta
  state: MatchState
  preferredDoubles: number[]
  /** Remaining darts in hand (3 for quick, 3 - pendingDarts.length for detailed). */
  dartsLeft?: number
  /** Preview remaining score for active thrower while entering darts/total. */
  previewPoints?: number | null
}

function lastVisitForSide(visits: VisitRecord[], side: number, set: number, leg: number): VisitRecord | null {
  for (let i = visits.length - 1; i >= 0; i--) {
    const v = visits[i]
    if (v.side === side && v.set === set && v.leg === leg) return v
  }
  return null
}

function sideAverage(visits: VisitRecord[], side: number, cricket: boolean): number | null {
  const own = visits.filter((v) => v.side === side)
  const darts = own.reduce((n, v) => n + v.dartsThrown, 0)
  if (darts === 0) return null
  const num = cricket
    ? own.reduce((n, v) => n + (v.marks ?? 0), 0)
    : own.reduce((n, v) => n + v.score, 0)
  return perThree(num, darts)
}

export function Scoreboard({
  meta,
  state,
  preferredDoubles,
  dartsLeft = 3,
  previewPoints = null,
}: ScoreboardProps) {
  const { t } = useTranslation()
  const layout = useLayout()
  const isX01 = meta.config.mode === 'x01'
  const showSets = meta.config.format.sets > 1
  const count = meta.sides.length

  const throwerNames = useMemo(() => {
    const map = new Map<string, string>()
    for (const side of meta.sides) {
      for (const m of side.members) map.set(m.id, m.name)
    }
    return map
  }, [meta.sides])

  const activeSide = state.throwerSide ?? 0
  const activeSideState = state.sides[activeSide]
  const activePoints =
    isX01 && previewPoints !== null && state.throwerSide === activeSide
      ? previewPoints
      : activeSideState?.points ?? 0

  const activeRoute = useMemo(() => {
    if (!isX01 || meta.config.mode !== 'x01' || state.status !== 'live' || !activeSideState) return []
    if (!activeSideState.opened) return []
    return suggestCheckouts(activePoints, dartsLeft, meta.config.out, {
      preferredDoubles,
      limit: 1,
    })[0] ?? []
  }, [isX01, meta.config, state.status, activeSideState, activePoints, dartsLeft, preferredDoubles])

  // Compact hero + mini-grid for 5–8 sides on phone so everything fits on one screen without scrolling.
  if (layout === 'phone' && count > 4 && activeSideState) {
    const activeMeta = meta.sides[activeSide]
    const activeAvg = sideAverage(state.visits, activeSide, !isX01)
    const activeLast = lastVisitForSide(state.visits, activeSide, state.set, state.leg)
    const activeMember = state.thrower ? throwerNames.get(state.thrower) : null

    return (
      <div className="stack-sm" style={{ gap: 6 }}>
        <div className="many-active-hero">
          <div style={{ minWidth: 0 }}>
            <div className="score-name">
              <span className="active-dot" />
              <span className="truncate">{sideDisplayName(activeMeta)}</span>
              {activeMeta.members.length > 1 && activeMember ? (
                <span className="muted truncate" style={{ fontSize: 'var(--text-xs)' }}>
                  ({activeMember})
                </span>
              ) : null}
            </div>
            <div className="score-meta" style={{ justifyContent: 'flex-start', marginTop: 2 }}>
              <span>
                {showSets ? `${t('match.setsShort')} ${activeSideState.setsWon} · ` : ''}
                {t('match.legsShort')} {activeSideState.legsWon}
              </span>
              <span>
                {isX01 ? t('match.avgShort') : t('match.mprShort')} {fmtDec(activeAvg, 1)}
              </span>
              {activeLast ? (
                <span>
                  {t('match.lastVisit')} {activeLast.bust ? t('match.bust') : activeLast.score}
                </span>
              ) : null}
            </div>
            {activeRoute.length > 0 ? (
              <div className="checkout-bar">
                <span className="checkout-route">{activeRoute.map(formatDartLabel).join(' · ')}</span>
              </div>
            ) : null}
          </div>
          <span className="score-main" style={{ color: 'var(--primary)' }}>
            {activePoints}
          </span>
        </div>

        <div className="many-mini-grid">
          {meta.sides.map((side, idx) => {
            const st = state.sides[idx]
            const isActive = state.throwerSide === idx
            return (
              <div key={idx} className={`many-mini-card ${isActive ? 'active' : ''}`}>
                <span className="many-mini-name truncate">{sideDisplayName(side)}</span>
                <div className="row-between" style={{ gap: 2 }}>
                  <span className="many-mini-score" data-testid={`score-${idx}`}>{st.points}</span>
                  <span className="muted tabular" style={{ fontSize: 10 }}>
                    {showSets ? `${st.setsWon}/${st.legsWon}` : st.legsWon}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const gridClass =
    count === 1 ? 'sides-1' : count === 2 ? 'sides-2' : count <= 4 ? 'sides-4' : 'sides-many'

  return (
    <div className={`scoreboard ${gridClass}`}>
      {meta.sides.map((side, idx) => {
        const st = state.sides[idx]
        const isActive = state.throwerSide === idx
        const avg = sideAverage(state.visits, idx, !isX01)
        const last = lastVisitForSide(state.visits, idx, state.set, state.leg)
        const displayedPoints = isActive && isX01 && previewPoints !== null ? previewPoints : st.points
        const route = isActive ? activeRoute : []
        const activeMember = isActive && side.members.length > 1 && state.thrower ? throwerNames.get(state.thrower) : null

        return (
          <div key={idx} className={`score-card ${isActive ? 'active' : ''}`}>
            <div className="score-card-top">
              <div className="score-name">
                {isActive ? <span className="active-dot" aria-hidden="true" /> : null}
                <span className="truncate">{sideDisplayName(side)}</span>
              </div>
              <span className="score-legs">
                {showSets ? `${st.setsWon}·${st.legsWon}` : `${t('match.legsShort')} ${st.legsWon}`}
              </span>
            </div>

            {activeMember ? (
              <span className="muted truncate" style={{ fontSize: 11 }}>
                {activeMember}
              </span>
            ) : null}

            <div className="score-main" data-testid={`score-${idx}`}>{displayedPoints}</div>

            <div className="score-meta">
              <span>
                {isX01 ? t('match.avgShort') : t('match.mprShort')} {fmtDec(avg, 1)}
              </span>
              {last ? (
                <span>
                  {last.bust ? t('match.bust') : isX01 ? last.score : `${last.marks ?? 0}M`}
                </span>
              ) : (
                <span>–</span>
              )}
            </div>

            {route.length > 0 ? (
              <div className="checkout-bar">
                <span className="checkout-route" aria-label={t('match.checkoutLabel')}>
                  {route.map(formatDartLabel).join(' · ')}
                </span>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

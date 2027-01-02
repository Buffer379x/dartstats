import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { DartCode } from '../engine'
import { BOARD_ORDER, BOARD_RADII, fieldBeside, type BoardPoint } from './board'
import './Dartboard.css'

const CX = 200
const CY = 200
const R_MISS = 192
const R_NUM = 176
const R_OUTER_D = 158
const R_INNER_D = 140
const R_OUTER_T = 104
const R_INNER_T = 86
const R_OUTER_BULL = 24
const R_INNER_BULL = 11

function polar(radius: number, angleDeg: number): [number, number] {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return [CX + radius * Math.cos(rad), CY + radius * Math.sin(rad)]
}

function arcSector(rInner: number, rOuter: number, startDeg: number, endDeg: number): string {
  const [x1, y1] = polar(rOuter, startDeg)
  const [x2, y2] = polar(rOuter, endDeg)
  const [x3, y3] = polar(rInner, endDeg)
  const [x4, y4] = polar(rInner, startDeg)
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ')
}

/** The four fields of a number, from the outside in. */
function fieldsOf(seg: number, i: number): { code: DartCode; path: string }[] {
  const [start, end] = [i * 18 - 9, i * 18 + 9]
  return [
    { code: `D${seg}`, path: arcSector(R_INNER_D, R_OUTER_D, start, end) },
    { code: `S${seg}`, path: arcSector(R_OUTER_T, R_INNER_D, start, end) },
    { code: `T${seg}`, path: arcSector(R_INNER_T, R_OUTER_T, start, end) },
    { code: `S${seg}`, path: arcSector(R_OUTER_BULL, R_INNER_T, start, end) },
  ]
}

/** The rings are drawn wider than they are, so that they can be touched. A dart has to stay inside its ring. */
const DRAWN = [R_INNER_BULL, R_OUTER_BULL, R_INNER_T, R_OUTER_T, R_INNER_D, R_OUTER_D]

function drawnAt([x, y]: BoardPoint): [number, number] {
  const radius = Math.hypot(x, y)
  const ring = BOARD_RADII.findIndex((r) => radius <= r)
  const [from, to] = [BOARD_RADII[ring - 1] ?? 0, BOARD_RADII[ring]]
  const [drawnFrom, drawnTo] = [DRAWN[ring - 1] ?? 0, DRAWN[ring]]
  // Next to the board everything is close enough.
  const drawn = ring < 0 ? Math.min(R_MISS - 4, R_OUTER_D + radius - BOARD_RADII[5]) : drawnFrom + ((radius - from) / (to - from)) * (drawnTo - drawnFrom)
  return [CX + (x / radius || 0) * drawn, CY - (y / radius || 0) * drawn]
}

export interface DartboardProps {
  /** Touching a field, to score with it or to look at it in the heatmap. */
  onSelect?: (code: DartCode) => void
  /** Optional highlight filter (e.g. cricket targets 15..20, 25). Others stay dim. */
  highlightSegments?: readonly number[]
  /** Heatmap mode: map of DartCode -> hit count. */
  heatmap?: Record<string, number>
  /** Colour of the heatmap: of the player looked at or of the one compared with. */
  tone?: 1 | 2
  /** Field with an outline. */
  marked?: string | null
  /** A field reached with the arrow keys. With it the board can have the focus. */
  onWalk?: (code: DartCode) => void
  /** The field below the mouse, null when it leaves. */
  onPoint?: (code: DartCode | null) => void
  /** Darts sticking in the board. */
  darts?: readonly BoardPoint[]
  /** Fields that were hit, where nobody knows at which point. */
  lit?: readonly DartCode[]
  /** Max width of the SVG in px, 'none' where the style sheet decides. */
  maxWidth?: number | 'none'
  disabled?: boolean
}

export function Dartboard({
  onSelect,
  highlightSegments,
  heatmap,
  tone = 1,
  marked,
  onPoint,
  onWalk,
  darts,
  lit,
  maxWidth = 340,
  disabled = false,
}: DartboardProps) {
  const { t } = useTranslation()
  const interactive = Boolean(onSelect) && !disabled

  const maxHeat = useMemo(() => {
    if (!heatmap) return 0
    return Math.max(0, ...Object.values(heatmap))
  }, [heatmap])

  const heatOpacity = (code: string): number => {
    if (!heatmap || maxHeat === 0) return 0
    const count = heatmap[code] ?? 0
    if (count === 0) return 0
    return 0.16 + 0.84 * Math.sqrt(count / maxHeat)
  }

  /** The fields that were hit stand out, everything else steps back. */
  const litClass = (code: string) => (lit?.length ? (lit.includes(code) ? 'dartboard-lit' : 'dartboard-unlit') : null)

  const isHighlighted = (segment: number) =>
    !highlightSegments || highlightSegments.includes(segment)

  const select = (code: DartCode) => {
    if (interactive && onSelect) onSelect(code)
  }

  // The bulls belong to no number, so the one they were reached from is kept.
  const number = useRef(20)
  const walk = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const from = (marked ?? 'T20') as DartCode
    if (/^[SDT]\d/.test(from)) number.current = Number(from.slice(1))
    const next = fieldBeside(from, e.key, number.current)
    if (!next) return
    e.preventDefault()
    number.current = next.number
    onWalk?.(next.code)
  }

  // A finger also leaves with a mouse event. What it touched stays chosen through onSelect.
  const pointing = (code: DartCode) =>
    onPoint && {
      onPointerEnter: (e: PointerEvent) => e.pointerType === 'mouse' && onPoint(code),
      onPointerLeave: (e: PointerEvent) => e.pointerType === 'mouse' && onPoint(null),
    }
  const heat = `var(--chart-${tone})`

  return (
    <div className="dartboard-wrap">
      <svg
        viewBox="0 0 400 400"
        className={`dartboard-svg ${heatmap ? 'dartboard-heat' : ''} ${interactive ? 'dartboard-interactive' : ''}`}
        style={{ maxWidth }}
        role="img"
        aria-label={heatmap ? t('stats.heatmapTitle') : t('match.boardView')}
        // To score there are the keys and the shortcuts, which also work while the board is shown.
        {...(onWalk ? { tabIndex: 0, onKeyDown: walk } : {})}
      >
        {/* Outer surround / Miss area */}
        <circle
          cx={CX}
          cy={CY}
          r={R_MISS}
          fill={heatmap ? 'transparent' : 'var(--board-surround)'}
          className={heatmap ? 'dartboard-ground' : 'dartboard-seg'}
          onClick={() => select('M')}
          {...pointing('M')}
        >
          {heatmap ? null : <title>Miss</title>}
        </circle>

        {BOARD_ORDER.map((seg, i) => {
          const even = i % 2 === 0
          const single = even ? 'var(--board-dark)' : 'var(--board-light)'
          const ring = even ? 'var(--board-red)' : 'var(--board-green)'
          const dim = !isHighlighted(seg)
          const [nx, ny] = polar(R_NUM, i * 18)

          return (
            <g key={seg} className={dim ? 'dartboard-seg-dim' : undefined}>
              {fieldsOf(seg, i).map((part, idx) => {
                const opacity = heatOpacity(part.code)
                return (
                  <g key={`${part.code}-${idx}`}>
                    <path
                      d={part.path}
                      fill={heatmap ? 'var(--chart-empty)' : part.code.startsWith('S') ? single : ring}
                      className="dartboard-seg"
                      onClick={() => select(part.code)}
                      {...pointing(part.code)}
                    >
                      {heatmap ? null : <title>{part.code}</title>}
                    </path>
                    {opacity > 0 ? (
                      <path
                        d={part.path}
                        fill={heat}
                        fillOpacity={opacity}
                        pointerEvents="none"
                      />
                    ) : null}
                    {litClass(part.code) ? <path d={part.path} className={litClass(part.code)!} /> : null}
                  </g>
                )
              })}
              <text x={nx} y={ny} className="dartboard-number">
                {seg}
              </text>
            </g>
          )
        })}

        {/* Outer bull (25) */}
        <g className={!isHighlighted(25) ? 'dartboard-seg-dim' : undefined}>
          <circle
            cx={CX}
            cy={CY}
            r={R_OUTER_BULL}
            fill={heatmap ? 'var(--chart-empty)' : 'var(--board-green)'}
            className="dartboard-seg"
            onClick={() => select('SB')}
            {...pointing('SB')}
          >
            {heatmap ? null : <title>25 (SB)</title>}
          </circle>
          {heatOpacity('SB') > 0 ? (
            <circle cx={CX} cy={CY} r={R_OUTER_BULL} fill={heat} fillOpacity={heatOpacity('SB')} pointerEvents="none" />
          ) : null}

          {litClass('SB') ? <circle cx={CX} cy={CY} r={R_OUTER_BULL} className={litClass('SB')!} /> : null}

          {/* Inner bull (50) */}
          <circle
            cx={CX}
            cy={CY}
            r={R_INNER_BULL}
            fill={heatmap ? 'var(--chart-empty)' : 'var(--board-red)'}
            className="dartboard-seg"
            onClick={() => select('DB')}
            {...pointing('DB')}
          >
            {heatmap ? null : <title>Bull (DB)</title>}
          </circle>
          {heatOpacity('DB') > 0 ? (
            <circle cx={CX} cy={CY} r={R_INNER_BULL} fill={heat} fillOpacity={heatOpacity('DB')} pointerEvents="none" />
          ) : null}
          {litClass('DB') ? <circle cx={CX} cy={CY} r={R_INNER_BULL} className={litClass('DB')!} /> : null}
        </g>

        {/* On top, so that no neighbour covers the outline */}
        {BOARD_ORDER.flatMap(fieldsOf)
          .filter((part) => part.code === marked)
          .map((part) => (
            <path key={part.path} d={part.path} className="dartboard-marked" />
          ))}
        {marked === 'SB' ? <circle cx={CX} cy={CY} r={R_OUTER_BULL} className="dartboard-marked" /> : null}
        {marked === 'DB' ? <circle cx={CX} cy={CY} r={R_INNER_BULL} className="dartboard-marked" /> : null}

        {darts?.map((point, i) => {
          const [x, y] = drawnAt(point)
          return <circle key={i} cx={x} cy={y} r={9} className="dartboard-dart" />
        })}
      </svg>
    </div>
  )
}

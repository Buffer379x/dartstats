import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DartCode } from '../engine'
import { BOARD_ORDER, BOARD_RADII, type BoardPoint } from './board'
import { fmtInt, formatDartLabel } from './format'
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
  /** Scoring mode: clicking a segment calls onSelect with the dart code. */
  onSelect?: (code: DartCode) => void
  /** Optional highlight filter (e.g. cricket targets 15..20, 25). Others stay dim. */
  highlightSegments?: readonly number[]
  /** Heatmap mode: map of DartCode -> hit count. */
  heatmap?: Record<string, number>
  /** Darts sticking in the board. */
  darts?: readonly BoardPoint[]
  /** Fields that were hit, where nobody knows at which point. */
  lit?: readonly DartCode[]
  /** Max width of the SVG in px. */
  maxWidth?: number
  disabled?: boolean
}

export function Dartboard({
  onSelect,
  highlightSegments,
  heatmap,
  darts,
  lit,
  maxWidth = 340,
  disabled = false,
}: DartboardProps) {
  const { t } = useTranslation()
  const [focused, setFocused] = useState<string | null>(null)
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
    else setFocused(code)
  }

  const top = heatmap ? Object.entries(heatmap).sort((a, b) => b[1] - a[1])[0] : undefined
  const focusedCount = focused && heatmap ? (heatmap[focused] ?? 0) : null

  return (
    <div className="dartboard-wrap">
      <svg
        viewBox="0 0 400 400"
        className={`dartboard-svg ${heatmap ? 'dartboard-heat' : ''} ${interactive ? 'dartboard-interactive' : ''}`}
        style={{ maxWidth }}
        role="img"
        aria-label={heatmap ? t('stats.heatmapTitle') : t('match.boardView')}
      >
        {/* Outer surround / Miss area */}
        <circle
          cx={CX}
          cy={CY}
          r={R_MISS}
          fill={heatmap ? 'transparent' : 'var(--board-surround)'}
          className={heatmap ? 'dartboard-ground' : 'dartboard-seg'}
          onClick={() => select('M')}
          onMouseEnter={() => setFocused('M')}
          onMouseLeave={() => setFocused(null)}
        >
          <title>{heatmap ? `Miss: ${fmtInt(heatmap.M ?? 0)}` : 'Miss'}</title>
        </circle>

        {BOARD_ORDER.map((seg, i) => {
          const start = i * 18 - 9
          const end = i * 18 + 9
          const even = i % 2 === 0
          const dim = !isHighlighted(seg)
          const singleFill = even ? 'var(--board-dark)' : 'var(--board-light)'
          const ringFill = even ? 'var(--board-red)' : 'var(--board-green)'
          const [nx, ny] = polar(R_NUM, i * 18)

          const parts: { code: DartCode; path: string; fill: string }[] = [
            { code: `D${seg}`, path: arcSector(R_INNER_D, R_OUTER_D, start, end), fill: ringFill },
            { code: `S${seg}`, path: arcSector(R_OUTER_T, R_INNER_D, start, end), fill: singleFill },
            { code: `T${seg}`, path: arcSector(R_INNER_T, R_OUTER_T, start, end), fill: ringFill },
            { code: `S${seg}`, path: arcSector(R_OUTER_BULL, R_INNER_T, start, end), fill: singleFill },
          ]

          return (
            <g key={seg} className={dim ? 'dartboard-seg-dim' : undefined}>
              {parts.map((part, idx) => {
                const heat = heatOpacity(part.code)
                return (
                  <g key={`${part.code}-${idx}`}>
                    <path
                      d={part.path}
                      fill={heatmap ? 'var(--chart-empty)' : part.fill}
                      className="dartboard-seg"
                      onClick={() => select(part.code)}
                      onMouseEnter={() => setFocused(part.code)}
                      onMouseLeave={() => setFocused(null)}
                    >
                      <title>
                        {heatmap ? `${formatDartLabel(part.code)}: ${fmtInt(heatmap[part.code] ?? 0)}` : part.code}
                      </title>
                    </path>
                    {heat > 0 ? (
                      <path
                        d={part.path}
                        fill="var(--chart-1)"
                        fillOpacity={heat}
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
            onMouseEnter={() => setFocused('SB')}
            onMouseLeave={() => setFocused(null)}
          >
            <title>{heatmap ? `25: ${fmtInt(heatmap.SB ?? 0)}` : '25 (SB)'}</title>
          </circle>
          {heatOpacity('SB') > 0 ? (
            <circle cx={CX} cy={CY} r={R_OUTER_BULL} fill="var(--chart-1)" fillOpacity={heatOpacity('SB')} pointerEvents="none" />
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
            onMouseEnter={() => setFocused('DB')}
            onMouseLeave={() => setFocused(null)}
          >
            <title>{heatmap ? `Bull: ${fmtInt(heatmap.DB ?? 0)}` : 'Bull (DB)'}</title>
          </circle>
          {heatOpacity('DB') > 0 ? (
            <circle cx={CX} cy={CY} r={R_INNER_BULL} fill="var(--chart-1)" fillOpacity={heatOpacity('DB')} pointerEvents="none" />
          ) : null}
          {litClass('DB') ? <circle cx={CX} cy={CY} r={R_INNER_BULL} className={litClass('DB')!} /> : null}
        </g>

        {darts?.map((point, i) => {
          const [x, y] = drawnAt(point)
          return <circle key={i} cx={x} cy={y} r={9} className="dartboard-dart" />
        })}
      </svg>

      {heatmap && top ? (
        <div className="dartboard-legend">
          <span>
            {focused
              ? `${formatDartLabel(focused)}: ${fmtInt(focusedCount)}`
              : t('stats.heatmapTop', { code: formatDartLabel(top[0]), count: top[1] })}
          </span>
          {focused ? null : <span>{`${t('match.miss')}: ${fmtInt(heatmap.M ?? 0)}`}</span>}
        </div>
      ) : null}
    </div>
  )
}

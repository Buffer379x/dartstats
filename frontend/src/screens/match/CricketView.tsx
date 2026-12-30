import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import {
  CRICKET_TARGETS,
  replay,
  type CricketConfig,
  type DartCode,
  type DartsVisitInput,
  type MatchEvent,
  type MatchState,
} from '../../engine'
import { engineSides } from '../../match/localMatch'
import { Dartboard } from '../../ui/Dartboard'
import { formatDartLabel } from '../../ui/format'
import { IconUndo } from '../../ui/icons'
import { sideDisplayName } from '../../ui/matchHelpers'
import { Button, SegmentedControl } from '../../ui/primitives'

function MarkGlyph({ count }: { count: number }) {
  if (count <= 0) return <span className="muted">·</span>
  if (count === 1) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" aria-label="1">
        <line x1="6" y1="18" x2="18" y2="6" stroke="var(--text)" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    )
  }
  if (count === 2) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" aria-label="2">
        <line x1="6" y1="18" x2="18" y2="6" stroke="var(--text)" strokeWidth="2.4" strokeLinecap="round" />
        <line x1="6" y1="6" x2="18" y2="18" stroke="var(--text)" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-label="3">
      <circle cx="12" cy="12" r="9" fill="none" stroke="var(--primary)" strokeWidth="2.2" />
      <line x1="7.5" y1="16.5" x2="16.5" y2="7.5" stroke="var(--primary)" strokeWidth="2.2" strokeLinecap="round" />
      <line x1="7.5" y1="7.5" x2="16.5" y2="16.5" stroke="var(--primary)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

export function CricketMarksTable({ meta, state }: { meta: MatchMeta; state: MatchState }) {
  const { t } = useTranslation()
  const config = meta.config as CricketConfig
  const showPoints = config.variant !== 'noscore'
  const showSets = config.format.sets > 1

  return (
    <div className="cricket-table-wrap">
      <table className="cricket-table">
        <thead>
          <tr>
            <th className="cricket-target-cell">{t('match.cricketTarget')}</th>
            {meta.sides.map((side, i) => (
              <th key={i} className={state.throwerSide === i ? 'active-col' : undefined}>
                <div className="truncate" style={{ maxWidth: 96, margin: '0 auto', fontWeight: 700 }}>
                  {sideDisplayName(side)}
                </div>
                <div className="muted" style={{ fontSize: 10 }}>
                  {showSets ? `${state.sides[i].setsWon}·${state.sides[i].legsWon}` : `${t('match.legsShort')} ${state.sides[i].legsWon}`}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {CRICKET_TARGETS.map((target) => (
            <tr key={target}>
              <td className="cricket-target-cell">{target === 25 ? t('match.bull') : target}</td>
              {state.sides.map((side, i) => (
                <td key={i} className={state.throwerSide === i ? 'active-col' : undefined}>
                  <MarkGlyph count={side.marks?.[target] ?? 0} />
                </td>
              ))}
            </tr>
          ))}
          {showPoints ? (
            <tr>
              <td className="cricket-target-cell">{t('match.cricketPoints')}</td>
              {state.sides.map((side, i) => (
                <td
                  key={i}
                  className={state.throwerSide === i ? 'active-col' : undefined}
                  style={{ fontWeight: 800, fontSize: 'var(--text-base)' }}
                >
                  {side.points}
                </td>
              ))}
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

interface CricketInputProps {
  meta: MatchMeta
  events: MatchEvent[]
  participant: string
  canUndo: boolean
  disabled?: boolean
  onCommit: (visit: DartsVisitInput) => void
  onUndo: () => void
  onBusyChange?: (busy: boolean) => void
}

export function CricketInput({
  meta,
  events,
  participant,
  canUndo,
  disabled = false,
  onCommit,
  onUndo,
  onBusyChange,
}: CricketInputProps) {
  const { t } = useTranslation()
  const [darts, setDarts] = useState<DartCode[]>([])
  const [mod, setMod] = useState<'S' | 'D' | 'T'>('S')
  const [view, setView] = useState<'keys' | 'board'>('keys')

  useEffect(() => {
    onBusyChange?.(darts.length > 0)
  }, [darts.length, onBusyChange])

  const shouldAutoCommit = useCallback(
    (next: DartCode[]): boolean => {
      if (next.length >= 3) return true
      // Probe engine: if <3 darts does not throw incomplete_visit, the leg was won on this dart.
      try {
        replay(meta.config, engineSides(meta), [
          ...events,
          { id: 'probe', type: 'visit', payload: { participant, kind: 'darts', darts: next } },
        ])
        return true
      } catch {
        return false
      }
    },
    [meta, events, participant],
  )

  const addDart = useCallback(
    (code: DartCode) => {
      if (disabled || darts.length >= 3) return
      const next = [...darts, code]
      if (shouldAutoCommit(next)) {
        onCommit({ participant, kind: 'darts', darts: next })
        setDarts([])
        setMod('S')
      } else {
        setDarts(next)
        setMod('S')
      }
    },
    [disabled, darts, shouldAutoCommit, onCommit, participant],
  )

  return (
    <div className="keypad-wrap">
      <div className="dart-slots">
        {[0, 1, 2].map((idx) => {
          const code = darts[idx]
          return (
            <button
              key={idx}
              type="button"
              className={`dart-slot ${code ? 'filled' : ''}`}
              disabled={!code || disabled}
              aria-label={code ? `${t('match.removeDart')} ${formatDartLabel(code)}` : t('match.dartSlot', { index: idx + 1 })}
              onClick={() => setDarts((prev) => prev.filter((_, i) => i !== idx))}
            >
              {code ? formatDartLabel(code) : '–'}
            </button>
          )
        })}
        <Button
          variant="secondary"
          size="sm"
          iconOnly
          aria-label={t('match.undo')}
          disabled={disabled || !canUndo}
          onClick={onUndo}
        >
          <IconUndo size={18} />
        </Button>
      </div>

      <div className="row-between" style={{ gap: 6 }}>
        {view === 'keys' ? (
          <div className="mod-row" style={{ flex: 1 }}>
            {(['S', 'D', 'T'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className="mod-btn"
                aria-pressed={mod === m}
                disabled={disabled}
                onClick={() => setMod(m)}
              >
                {m === 'S' ? t('match.single') : m === 'D' ? t('match.double') : t('match.triple')}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <SegmentedControl
          ariaLabel={t('match.detailedMode')}
          value={view}
          onChange={setView}
          options={[
            { value: 'keys', label: t('match.keysView') },
            { value: 'board', label: t('match.boardView') },
          ]}
        />
      </div>

      {view === 'board' ? (
        <Dartboard
          onSelect={addDart}
          highlightSegments={CRICKET_TARGETS}
          disabled={disabled}
          maxWidth={270}
        />
      ) : (
        <div className="cricket-keys">
          {[20, 19, 18, 17, 16, 15].map((seg) => (
            <button
              key={seg}
              type="button"
              className="num-key"
              disabled={disabled}
              onClick={() => addDart(`${mod}${seg}`)}
            >
              {mod === 'S' ? seg : `${mod}${seg}`}
            </button>
          ))}
          <button type="button" className="num-key" disabled={disabled} onClick={() => addDart('SB')}>
            {t('match.outerBull')}
          </button>
          <button type="button" className="num-key" disabled={disabled} onClick={() => addDart('DB')}>
            {t('match.bull')}
          </button>
          <button
            type="button"
            className="num-key seg-key-accent"
            style={{ gridColumn: 'span 4', minHeight: 44, fontSize: 'var(--text-md)' }}
            disabled={disabled}
            onClick={() => addDart('M')}
          >
            {t('match.miss')}
          </button>
        </div>
      )}
    </div>
  )
}

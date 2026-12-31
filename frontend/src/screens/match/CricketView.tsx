import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import {
  CRICKET_TARGETS,
  replay,
  type DartCode,
  type DartsVisitInput,
  type MatchEvent,
  type MatchState,
} from '../../engine'
import { engineSides } from '../../match/localMatch'
import { IconPlay } from '../../ui/icons'
import { sideDisplayName } from '../../ui/matchHelpers'
import { DartSlots } from './DartSlots'
import { BoardInput } from './DetailedInput'

/** One, two, three hits as on a chalkboard: a stroke, a cross, a cross in a circle. */
function Mark({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <svg className={`mark ${count >= 3 ? 'mark-closed' : ''}`} viewBox="0 0 24 24" role="img" aria-label={String(Math.min(count, 3))}>
      <path d={count >= 3 ? 'M7.5 16.5l9-9' : 'M5 19L19 5'} />
      {count >= 2 ? <path d={count >= 3 ? 'M7.5 7.5l9 9' : 'M5 5l14 14'} /> : null}
      {count >= 3 ? <circle cx="12" cy="12" r="10" /> : null}
    </svg>
  )
}

/** Two sides stand left and right of the numbers, more of them next to each other. */
export function CricketMarks({
  meta,
  state,
  sides = state.sides,
}: {
  meta: MatchMeta
  state: MatchState
  /** With the darts of the visit under way. */
  sides?: MatchState['sides']
}) {
  const { t } = useTranslation()
  const names = meta.sides.map(sideDisplayName)
  const duel = names.length === 2
  const target = (n: number) => (
    <th scope="row" className="cricket-target fig">
      {n === 25 ? t('match.bull') : n}
    </th>
  )
  const cell = (n: number, side: number) => (
    <td key={side} className={state.throwerSide === side ? 'cricket-turn' : undefined}>
      <Mark count={sides[side].marks?.[n] ?? 0} />
    </td>
  )

  return (
    <table className={`cricket-table ${duel ? 'cricket-duel' : ''}`}>
      <thead className={names.length <= 2 ? 'sr-only' : undefined}>
        <tr>
          {duel ? <th scope="col">{names[0]}</th> : null}
          <th scope="col">
            <span className="sr-only">{t('match.cricketTarget')}</span>
          </th>
          {names.map((name, i) =>
            duel && i === 0 ? null : (
              <th key={i} scope="col" className={state.throwerSide === i ? 'cricket-turn' : undefined}>
                <span className="truncate">{name}</span>
              </th>
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {CRICKET_TARGETS.map((n) => {
          const closed = sides.length > 1 && sides.every((side) => (side.marks?.[n] ?? 0) >= 3)
          return (
            <tr key={n} className={closed ? 'cricket-done' : undefined}>
              {duel ? cell(n, 0) : null}
              {target(n)}
              {sides.map((_, i) => (duel && i === 0 ? null : cell(n, i)))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** Marks and points as if the visit ended after these darts. Undefined where the rules do not allow them. */
export function cricketSidesAfter(
  meta: MatchMeta, events: MatchEvent[], participant: string, darts: DartCode[],
): MatchState['sides'] | undefined {
  const visit = [...darts, 'M', 'M', 'M'].slice(0, 3) as DartCode[]
  try {
    return replay(meta.config, engineSides(meta), [
      ...events,
      { id: 'preview', type: 'visit', payload: { participant, kind: 'darts', darts: visit } },
    ]).sides
  } catch {
    return undefined
  }
}

interface CricketInputProps {
  meta: MatchMeta
  events: MatchEvent[]
  participant: string
  canUndo: boolean
  disabled?: boolean
  onCommit: (visit: DartsVisitInput) => void
  onUndo: () => void
  onPreviewChange?: (darts: DartCode[]) => void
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
  onPreviewChange,
  onBusyChange,
}: CricketInputProps) {
  const { t } = useTranslation()
  const [darts, setDarts] = useState<DartCode[]>([])
  const [view, setView] = useState<'keys' | 'board'>('keys')

  useEffect(() => {
    onBusyChange?.(darts.length > 0)
  }, [darts.length, onBusyChange])

  useEffect(() => {
    onPreviewChange?.(darts)
  }, [darts, onPreviewChange])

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
      } else {
        setDarts(next)
      }
    },
    [disabled, darts, shouldAutoCommit, onCommit, participant],
  )

  return (
    <div className="score-input">
      <DartSlots
        darts={darts}
        disabled={disabled}
        canUndo={canUndo}
        onRemove={(index) => setDarts((prev) => prev.filter((_, i) => i !== index))}
        onUndo={onUndo}
      />

      {view === 'board' ? (
        <BoardInput highlight={CRICKET_TARGETS} disabled={disabled} onSelect={addDart} onClose={() => setView('keys')} />
      ) : (
        <>
          {/* Every field that counts has its own key, so each dart is one touch. */}
          <div className="keys keys-cricket">
            {(['T', 'D', 'S'] as const).map((ring) =>
              [20, 19, 18, 17, 16, 15].map((seg) => (
                <button
                  key={`${ring}${seg}`}
                  type="button"
                  className={`key ${ring === 'S' ? '' : 'key-ring'}`}
                  disabled={disabled}
                  onClick={() => addDart(`${ring}${seg}`)}
                >
                  {ring === 'S' ? seg : `${ring}${seg}`}
                </button>
              )),
            )}
          </div>
          <div className="keys keys-cricket-rest">
            <button type="button" className="key" disabled={disabled} onClick={() => addDart('SB')}>
              {t('match.outerBull')}
            </button>
            <button type="button" className="key key-word" disabled={disabled} onClick={() => addDart('DB')}>
              {t('match.bull')}
            </button>
            <button type="button" className="key key-word" disabled={disabled} onClick={() => addDart('M')}>
              {t('match.miss')}
            </button>
            <button type="button" className="key key-icon key-flat" aria-label={t('match.boardView')} onClick={() => setView('board')}>
              <IconPlay size={22} />
            </button>
          </div>
        </>
      )}
    </div>
  )
}

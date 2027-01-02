import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta, ScoreMeta } from '../../api/types'
import {
  CRICKET_TARGETS,
  type DartCode,
  type DartsVisitInput,
  type MatchEvent,
  type MatchState,
} from '../../engine'
import { sideDisplayName } from '../../ui/matchHelpers'
import { ConfirmVisit, type Confirm } from './ConfirmVisit'
import { DartSlots, type Redo } from './DartSlots'
import { BoardInput, BoardKey, type OnBoard } from './DetailedInput'
import { useVisitDarts } from './useVisitDarts'
import { isComplete } from './visitLogic'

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
  meta: ScoreMeta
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

export interface DartInputProps {
  meta: MatchMeta
  events: MatchEvent[]
  participant: string
  /** With it a complete visit waits for a last look. */
  confirm?: Confirm
  canUndo: boolean
  redo?: Redo
  disabled?: boolean
  /** The dartboard instead of the keys. */
  onBoard: OnBoard
  onSwitch: (onBoard: OnBoard) => void
  onCommit: (visit: DartsVisitInput) => void
  onUndo: () => void
  onPreviewChange?: (darts: DartCode[]) => void
  onBusyChange?: (busy: boolean) => void
}

export function CricketInput({
  meta,
  events,
  participant,
  confirm,
  canUndo,
  redo,
  disabled = false,
  onBoard,
  onSwitch,
  onCommit,
  onUndo,
  onPreviewChange,
  onBusyChange,
}: DartInputProps) {
  const { t } = useTranslation()
  const { darts, at, before, including, put, choose, takeOut } = useVisitDarts()

  useEffect(() => {
    onBusyChange?.(darts.length > 0)
  }, [darts.length, onBusyChange])

  // The board shows what counted before the dart that is being replaced.
  const upTo = before.length
  useEffect(() => {
    onPreviewChange?.(darts.slice(0, upTo))
  }, [darts, upTo, onPreviewChange])

  const visit: DartsVisitInput = { participant, kind: 'darts', darts }
  const complete = useMemo(() => confirm !== undefined && at === null && darts.length > 0 && isComplete(meta, events, participant, darts), [confirm, at, darts, meta, events, participant])

  const addDart = (code: DartCode) => {
    if (disabled || complete) return
    const over = (all: DartCode[]) => isComplete(meta, events, participant, all)
    const next = including(code, over)
    if (!confirm && over(next)) {
      onCommit({ participant, kind: 'darts', darts: next })
      put([])
    } else {
      put(next)
    }
  }

  return (
    <div className="score-input">
      <DartSlots
        darts={darts}
        disabled={disabled}
        canUndo={canUndo}
        redo={redo}
        at={at}
        onChoose={choose}
        onTakeOut={takeOut}
        onUndo={onUndo}
      />

      {onBoard ? (
        <BoardInput back={onBoard} highlight={CRICKET_TARGETS} disabled={disabled} onSelect={addDart} onClose={() => onSwitch(false)} />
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
            <BoardKey onSwitch={onSwitch} />
          </div>
        </>
      )}

      {confirm && complete ? <ConfirmVisit ending={confirm(visit)} onConfirm={() => onCommit(visit)} /> : null}
    </div>
  )
}

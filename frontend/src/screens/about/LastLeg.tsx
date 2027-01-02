import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ScoreMeta } from '../../api/types'
import { replay, suggestCheckouts, type DartCode, type MatchEvent, type X01Config } from '../../engine'
import { middleOf, type BoardPoint } from '../../ui/board'
import { Dartboard } from '../../ui/Dartboard'
import { dartShort, formatDartLabel } from '../../ui/format'
import { Button } from '../../ui/primitives'
import { Scoreboard } from '../match/Scoreboard'
import { previewX01Darts } from '../match/visitLogic'
import '../match/MatchScreen.css'

const CONFIG: X01Config = { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } }
const META: ScoreMeta = {
  config: CONFIG,
  sides: ['Ada', 'Ben'].map((name) => ({ name: null, members: [{ id: name, name }] })) as unknown as ScoreMeta['sides'],
}
const SIDES = META.sides.map((side) => ({ members: side.members.map((m) => m.id) }))

const visit = (participant: string, darts: DartCode[] | number, i: number): MatchEvent => ({
  id: String(i), type: 'visit',
  payload: typeof darts === 'number' ? { participant, kind: 'total', total: darts } : { participant, kind: 'darts', darts },
})
/** So far: Ada has 170 left, the highest checkout there is, and Ben stands on 32. */
const SO_FAR = [100, 140, 85, 121, 81, 108, 65, 100].map((total, i) => visit(i % 2 ? 'Ben' : 'Ada', total, i))
const REST = 170
const NO_ROUTE: DartCode[] = ['T20', 'T19', 'DB']

/** Darts in the same field stick beside each other, along the ring, so that none of them leaves it. */
const stuck = (darts: DartCode[]): BoardPoint[] =>
  darts.flatMap((code, i) => {
    if (code === 'M') return []
    const [x, y] = middleOf(code)
    const aside = [0, 1, -1][darts.slice(0, i).filter((d) => d === code).length]
    const r = Math.hypot(x, y)
    return [r < 1 ? ([x + 4 * aside, y] as const) : ([x - (7 * aside * y) / r, y + (7 * aside * x) / r] as const)]
  })

/** The end of a leg to try out, on the real scoreboard and by the real rules. Nothing of it is stored. */
export function LastLeg({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [darts, setDarts] = useState<DartCode[]>([])
  const now = previewX01Darts(REST, true, darts, CONFIG)
  const events = useMemo(() => {
    if (!now.complete) return SO_FAR
    const own = [...SO_FAR, visit('Ada', darts, 8)]
    // Whoever leaves something gets to know why it matters.
    return now.finish ? own : [...own, visit('Ben', ['D16'], 9)]
  }, [now.complete, now.finish, darts])
  const state = useMemo(() => replay(CONFIG, SIDES, events), [events])
  const left = 3 - darts.length
  const route = now.complete ? [] : (suggestCheckouts(now.points, left, 'double', { limit: 1 })[0] ?? [])
  const keys = route.length > 0 ? route : NO_ROUTE.slice(0, left)

  const message = now.finish
    ? t(darts.length === 3 ? 'about.legWonHigh' : 'about.legWon')
    : now.bust
      ? t('about.legBust')
      : now.complete
        ? t('about.legLost', { rest: now.points })
        : darts.length === 0
          ? t('about.legStart')
          : t('about.legOn', { rest: now.points, count: left })

  return (
    <div className="leg">
      <div className="leg-intro">{children}</div>
      <div className="leg-score">
        <div className="leg-board">
          <Scoreboard meta={META} state={state} previewPoints={now.complete ? null : now.points} route={route} bustSide={now.bust ? 0 : null} />
        </div>
        <div className="leg-foot">
          <p className="leg-message" role="status">
            {message}
          </p>
          <div className="leg-keys">
            {now.complete ? (
              <Button onClick={() => setDarts([])}>{t('about.legAgain')}</Button>
            ) : (
              keys.map((code, i) => (
                <Button key={i} aria-label={t('match.enterDart', { dart: formatDartLabel(code) })} onClick={() => setDarts((prev) => [...prev, code])}>
                  {dartShort(code)}
                </Button>
              ))
            )}
          </div>
        </div>
      </div>
      <div className="leg-dartboard">
        <Dartboard maxWidth="none" darts={stuck(darts)} disabled={now.complete} onSelect={(code) => setDarts((prev) => (prev.length < 3 ? [...prev, code] : prev))} />
      </div>
    </div>
  )
}

import { useTranslation } from 'react-i18next'
import { fmtInt } from '../ui/format'
import { IconCheck } from '../ui/icons'
import type { GoalProgress } from './goals'
import './GoalRow.css'

const TOPIC = { matches: 'games', sessions: 'training', minutes: 'training', count180: 'scoring' } as const

/** How far a goal is. Said in figures as well, the bar is only for the glance. */
export function GoalRow({ goal, done }: GoalProgress) {
  const { t } = useTranslation()
  const reached = done !== null && done >= goal.target
  return (
    <span className="goal">
      <span className="goal-name">
        <span className="strong">{t(`goals.kinds.${goal.kind}`)}</span>
        <span className="small muted">{t(`goals.periods.${goal.period}`)}</span>
      </span>
      {reached ? (
        <>
          <span className="sr-only">{t('goals.reached')}</span>
          <IconCheck size={20} />
        </>
      ) : null}
      <span className="fig fig-md">{`${fmtInt(done)}/${fmtInt(goal.target)}`}</span>
      <span className={`goal-bar topic-${TOPIC[goal.kind]}`} aria-hidden="true">
        <span style={{ width: `${Math.min(1, (done ?? 0) / goal.target) * 100}%` }} />
      </span>
    </span>
  )
}

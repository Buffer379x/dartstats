import { useTranslation } from 'react-i18next'
import type { PlayerStats } from '../../api/types'
import { PeriodBarChart } from '../../ui/Charts'
import { fmtDec, fmtInt, fmtMonth, fmtShortDate } from '../../ui/format'
import { Section } from '../../ui/primitives'
import { trainingPeriods, trainingStep } from './periods'
import { StatLines } from './StatsSections'
import { usePeriodLabel } from './usePeriodLabel'

type Training = PlayerStats['training']

/** How much and how regularly somebody trains. What came of it stands with the programs. */
export function TrainingSection({ training, other, names }: { training: Training; other?: Training; names: [string, string] }) {
  const { t } = useTranslation()
  const step = trainingStep(training.days.map((d) => d.date))
  const dateLabel = usePeriodLabel(step)
  const periods = trainingPeriods(training.days, step)
  const perSession = (x: Training) => fmtDec(x.sessions > 0 ? x.days.reduce((sum, d) => sum + d.minutes, 0) / x.sessions : null, 1)

  return (
    <Section title={t('stats.trainingTitle')} topic="training" className="chart-training">
      <StatLines
        names={names}
        lines={[
          {
            label: t('stats.trainingSessions'),
            value: fmtInt(training.sessions),
            other: other && fmtInt(other.sessions),
            sub: other ? undefined : t('stats.trainingDays', { count: training.days.length }),
          },
          { label: t('stats.trainingTime'), value: fmtInt(training.minutes), other: other && fmtInt(other.minutes) },
          { label: t('stats.trainingPerSession'), value: perSession(training), other: other && perSession(other) },
        ]}
      />
      {periods.length > 1 ? (
        <>
          <PeriodBarChart
            title={t('stats.trainingChart')}
            amountTitle={t('stats.trainingTime')}
            periods={periods.map((p) => ({
              date: p.date,
              amount: p.minutes,
              note: t('stats.trainingPeriod', { count: p.sessions, minutes: fmtInt(p.minutes) }),
            }))}
            dateLabel={dateLabel}
            axisLabel={step === 'month' ? fmtMonth : fmtShortDate}
          />
          <p className="small muted">
            {step === 'day' ? null : t(step === 'week' ? 'stats.trainingWeeks' : 'stats.trainingMonths')}
          </p>
        </>
      ) : null}
    </Section>
  )
}

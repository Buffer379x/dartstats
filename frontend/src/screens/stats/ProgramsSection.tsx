import { useTranslation } from 'react-i18next'
import type { ProgramStats } from '../../api/types'
import type { GameConfig } from '../../engine'
import { TrendLineChart, type TrendPoint } from '../../ui/Charts'
import { dayOf } from '../../ui/dates'
import { fmtDate, fmtDec, fmtInt, fmtPct } from '../../ui/format'
import { IconChevronRight } from '../../ui/icons'
import { formatModeShort, formatResult, formatRules, isBetter, programKey, resultLabel } from '../../ui/modes'
import { Section } from '../../ui/primitives'
import { StatLines } from './StatsSections'

/** The server leaves out how long it was played. For the texts that is one leg. */
const configOf = (p: ProgramStats) => ({ ...p.config, format: { type: 'first_to', legs: 1, sets: 1 } }) as GameConfig

/** The best result of every day. */
function byDay(p: ProgramStats): TrendPoint[] {
  const days = new Map<string, TrendPoint>()
  for (const { date, result } of p.history) {
    const day = dayOf(new Date(date))
    const known = days.get(day)
    const best = known?.average ?? null
    days.set(day, {
      date: day,
      average: best === null || isBetter(configOf(p), result, best) ? result : best,
      darts: 0,
      matches: (known?.matches ?? 0) + 1,
    })
  }
  return [...days.values()]
}

/** Records and training programs: the best result of each, and behind it how it came about. */
export function ProgramsSection({ programs, other }: { programs: ProgramStats[]; other?: ProgramStats[] }) {
  const { t } = useTranslation()
  const sorted = programs.toSorted((a, b) => b.sessions - a.sessions)
  return (
    <Section title={t('modes.records')}>
      <div className={`programs ${other ? 'programs-pair' : ''}`}>
        {sorted.map((p) => {
          const config = configOf(p)
          const rival = other?.find((o) => programKey(o.config) === programKey(p.config))
          const trend = byDay(p)
          return (
            <details key={programKey(p.config)} className="program">
              <summary>
                <IconChevronRight size={18} />
                <span className="grow">
                  <span className="program-name">{formatModeShort(config)}</span>
                  <span className="stat-sub">{formatRules(config)}</span>
                </span>
                <span className="fig fig-md">
                  <span className="sr-only">{t('modes.bestLabel')}: </span>
                  {formatResult(config, p.best)}
                </span>
                {other ? <span className="fig fig-md stat-other">{formatResult(config, rival?.best ?? null)}</span> : null}
              </summary>
              <div className="stack-sm program-more">
                <StatLines
                  lines={[
                    ...(p.best === null
                      ? []
                      : [
                          { label: t('modes.bestLabel'), value: formatResult(config, p.best), sub: `${resultLabel(config)}, ${fmtDate(p.bestAt)}` },
                          { label: t('modes.averageLabel'), value: fmtDec(p.average, 1) },
                        ]),
                    ...(p.hits === null ? [] : [{ label: t('modes.hitRate'), value: fmtPct(p.darts > 0 ? p.hits / p.darts : null) }]),
                    { label: t('modes.played'), value: fmtInt(p.sessions), sub: t('modes.minutes', { count: p.minutes }) },
                  ]}
                />
                {trend.length > 1 ? <TrendLineChart title={t('modes.trend')} digits={0} series={[{ name: '', points: trend }]} /> : null}
              </div>
            </details>
          )
        })}
      </div>
    </Section>
  )
}

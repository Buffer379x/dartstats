import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import { useMe } from '../../app/session'
import { matchStats, type MatchState } from '../../engine'
import { engineSides } from '../../match/localMatch'
import { RangeBarChart } from '../../ui/Charts'
import { fmtDec, fmtInt } from '../../ui/format'
import { isClassic } from '../../ui/modes'
import { Section, SegmentedControl, SelectInput } from '../../ui/primitives'
import { Comparison } from './Comparison'
import { CourseSection } from './CourseSection'
import { hasCourse } from './course'
import { CheckoutSection, DoublesSection, StatLines } from './StatsSections'
import { HeatmapSection } from './HeatmapSection'

/** Everyone in one match side by side, then one of them in detail. Also while it is running and without a connection. */
export function MatchStatsView({ meta, state }: { meta: Pick<MatchMeta, 'config' | 'sides'>; state: MatchState }) {
  const { t } = useTranslation()
  const me = useMe()
  const participants = useMemo(() => meta.sides.flatMap((s) => s.members), [meta.sides])
  const [chosen, setChosen] = useState<string | null>(null)
  const current =
    participants.find((p) => p.id === chosen) ?? participants.find((p) => p.playerId === me.playerId) ?? participants[0]
  const stats = useMemo(() => matchStats(meta.config, engineSides(meta), state, current.id), [meta, state, current.id])
  const isX01 = meta.config.mode === 'x01'

  if (state.visits.length === 0) {
    return (
      <p className="muted" data-testid="match-stats">
        {t('match.noVisits')}
      </p>
    )
  }

  const bestLeg = { label: t('stats.bestLeg'), value: fmtInt(stats.legs.bestDarts) }

  return (
    <div className="match-stats" data-testid="match-stats">
      <Section title={t('stats.compared')} topic="games">
        <Comparison meta={meta} state={state} full />
      </Section>
      {hasCourse(meta.config) ? <CourseSection meta={meta} state={state} /> : null}

      {participants.length > 3 ? (
        <SelectInput aria-label={t('stats.player')} value={current.id} onChange={(e) => setChosen(e.target.value)}>
          {participants.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectInput>
      ) : participants.length > 1 ? (
        <SegmentedControl
          full
          ariaLabel={t('stats.player')}
          value={current.id}
          onChange={setChosen}
          options={participants.map((p) => ({ value: p.id, label: p.name }))}
        />
      ) : null}

      <div className="match-stats-parts">
        {isX01 ? (
          <>
            <CheckoutSection checkout={stats.checkout} />
            <DoublesSection checkout={stats.checkout} />
            <Section title={t('stats.rangesTitle')} topic="scoring">
              <RangeBarChart title={t('stats.rangesTitle')} series={[{ name: current.name, ranges: stats.x01.ranges }]} />
            </Section>
            <Section title={t('stats.more')} topic="games">
              <StatLines
                lines={[
                  bestLeg,
                  { label: t('stats.highestOpening'), value: fmtInt(stats.x01.highestOpening) },
                  { label: t('stats.deviation'), value: fmtDec(stats.x01.deviation, 1) },
                ]}
              />
            </Section>
          </>
        ) : isClassic(meta.config) ? (
          <Section title={t('stats.more')} topic="games">
            <StatLines lines={[bestLeg]} />
          </Section>
        ) : null}
      </div>
      <HeatmapSection
        key={current.id}
        players={[{ name: current.name, darts: stats.darts, offTarget: stats.offTarget, doubles: stats.checkout.doubles }]}
      />
    </div>
  )
}

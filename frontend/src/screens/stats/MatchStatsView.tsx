import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import { useMe } from '../../app/session'
import { matchStats, type MatchState } from '../../engine'
import { engineSides } from '../../match/localMatch'
import { RangeBarChart } from '../../ui/Charts'
import { fmtDec, fmtInt } from '../../ui/format'
import { Card, SegmentedControl, SelectInput, StatTile } from '../../ui/primitives'
import { CheckoutCard, HeatmapCard } from './StatsCards'

/** Figures of one participant in one match, also while it is running and without a connection. */
export function MatchStatsView({ meta, state }: { meta: Pick<MatchMeta, 'config' | 'sides'>; state: MatchState }) {
  const { t } = useTranslation()
  const me = useMe()
  const participants = useMemo(() => meta.sides.flatMap((s) => s.members), [meta.sides])
  const [chosen, setChosen] = useState<string | null>(null)
  const current =
    participants.find((p) => p.id === chosen) ?? participants.find((p) => p.playerId === me.playerId) ?? participants[0]
  const stats = useMemo(
    () => matchStats(meta.config, engineSides(meta), state, current.id),
    [meta, state, current.id],
  )
  const isX01 = meta.config.mode === 'x01'
  const visits = isX01 ? stats.x01.visits : stats.cricket.visits
  const thrown = isX01 ? stats.x01.darts : stats.cricket.darts
  const bestLeg = (
    <StatTile
      label={t('stats.bestLeg')}
      value={fmtInt(stats.legs.bestDarts)}
      sub={t('stats.legsWon', { count: stats.legs.won })}
    />
  )

  return (
    <div className="match-stats stack" data-testid="match-stats">
      {participants.length > 2 ? (
        <SelectInput aria-label={t('stats.player')} value={current.id} onChange={(e) => setChosen(e.target.value)}>
          {participants.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectInput>
      ) : participants.length === 2 ? (
        <SegmentedControl
          full
          ariaLabel={t('stats.player')}
          value={current.id}
          onChange={setChosen}
          options={participants.map((p) => ({ value: p.id, label: p.name }))}
        />
      ) : null}

      {visits === 0 ? (
        <Card>
          <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
            {t('match.noVisits')}
          </p>
        </Card>
      ) : (
        <>
          <div className="match-stats-tiles">
            {isX01 ? (
              <>
                <StatTile
                  label={t('stats.average')}
                  value={fmtDec(stats.x01.average, 2)}
                  sub={t('stats.cricketVisits', { visits, darts: thrown })}
                  highlight
                />
                <StatTile label={t('stats.first9')} value={fmtDec(stats.x01.first9, 2)} />
                <StatTile
                  label={t('stats.highestVisit')}
                  value={fmtInt(stats.x01.highestVisit)}
                  sub={`${t('stats.highestOpening')}: ${fmtInt(stats.x01.highestOpening)}`}
                />
                <StatTile
                  label="100+ / 140+ / 180"
                  value={[100, 140, 180].map((from) => stats.x01.ranges.find((r) => r.from === from)?.count ?? 0).join(' / ')}
                />
                <StatTile label={t('stats.deviation')} value={fmtDec(stats.x01.deviation, 1)} />
                {bestLeg}
              </>
            ) : (
              <>
                <StatTile
                  label={t('stats.cricketMpr')}
                  value={fmtDec(stats.cricket.marksPerRound, 2)}
                  sub={t('stats.cricketVisits', { visits, darts: thrown })}
                  highlight
                />
                {bestLeg}
              </>
            )}
          </div>

          <div className="match-stats-cards">
            <HeatmapCard darts={stats.darts} />
            {isX01 ? (
              <>
                <CheckoutCard checkout={stats.checkout} />
                <Card>
                  <div className="card-header">
                    <h2 className="card-title">{t('stats.rangesTitle')}</h2>
                  </div>
                  <RangeBarChart
                    title={t('stats.rangesTitle')}
                    series={[{ name: current.name, colorVar: '--chart-series-1', ranges: stats.x01.ranges }]}
                  />
                </Card>
              </>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ApiError } from '../api/client'
import { api, type StatsFilter } from '../api/endpoints'
import { usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { RangeBarChart, TrendLineChart } from '../ui/Charts'
import { Dartboard } from '../ui/Dartboard'
import { errorText, fmtDec, fmtInt, fmtPct, formatDartLabel, formatDoubleLabel } from '../ui/format'
import { useLayout } from '../ui/layout'
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  OfflineBanner,
  SegmentedControl,
  SelectInput,
  StatTile,
  TextInput,
} from '../ui/primitives'
import './StatsScreen.css'

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'year' | 'all' | 'custom'

function toDateStr(d: Date): string {
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function dateRangeFor(preset: DatePreset, customFrom: string, customTo: string): { from?: string; to?: string } {
  const now = new Date()
  if (preset === 'all') return {}
  if (preset === 'custom') {
    const out: { from?: string; to?: string } = {}
    if (customFrom) out.from = customFrom
    if (customTo) out.to = customTo
    return out
  }
  if (preset === 'today') {
    const d = toDateStr(now)
    return { from: d, to: d }
  }
  const start = new Date(now)
  if (preset === '7d') start.setDate(start.getDate() - 6)
  else if (preset === '30d') start.setDate(start.getDate() - 29)
  else if (preset === 'month') start.setDate(1)
  else if (preset === 'year') {
    start.setMonth(0, 1)
  }
  return { from: toDateStr(start) }
}

export function StatsScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const layout = useLayout()
  const [searchParams] = useSearchParams()
  const offline = state.status === 'ready' && state.offline

  const playersQuery = usePlayers()
  const players = useMemo(() => playersQuery.data ?? [], [playersQuery.data])

  const [playerId, setPlayerId] = useState<string>(() => searchParams.get('player') || me.playerId)
  const [compareId, setCompareId] = useState<string>('')
  const [preset, setPreset] = useState<DatePreset>('30d')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [mode, setMode] = useState<string>('')
  const [context, setContext] = useState<string>('')
  const [opponent, setOpponent] = useState<string>('')

  const filter = useMemo<StatsFilter>(() => {
    const { from, to } = dateRangeFor(preset, customFrom, customTo)
    const f: StatsFilter = {}
    if (from) f.from = from
    if (to) f.to = to
    if (mode) f.mode = mode
    if (context) f.context = context
    if (opponent) f.opponent = opponent
    return f
  }, [preset, customFrom, customTo, mode, context, opponent])

  const primaryQuery = useQuery({
    queryKey: ['stats', playerId, filter],
    queryFn: ({ signal }) => api.stats(playerId, filter, signal),
    enabled: !offline && Boolean(playerId),
  })

  const compareQuery = useQuery({
    queryKey: ['stats', compareId, filter],
    queryFn: ({ signal }) => api.stats(compareId, filter, signal),
    enabled: !offline && Boolean(compareId) && compareId !== playerId,
  })

  const primaryName = players.find((p) => p.id === playerId)?.name ?? me.name
  const compareName = players.find((p) => p.id === compareId)?.name ?? ''

  const stats = primaryQuery.data
  const other = compareId && compareId !== playerId ? compareQuery.data : undefined

  const totalDetailedDarts = useMemo(() => {
    if (!stats) return 0
    return Object.values(stats.darts).reduce((a, b) => a + b, 0)
  }, [stats])

  const topDart = useMemo(() => {
    if (!stats) return null
    let bestCode: string | null = null
    let bestCount = 0
    for (const [code, count] of Object.entries(stats.darts)) {
      if (count > bestCount) {
        bestCount = count
        bestCode = code
      }
    }
    return bestCode ? { code: bestCode, count: bestCount } : null
  }, [stats])

  const hasData =
    stats &&
    (stats.matches.played > 0 ||
      stats.x01.visits > 0 ||
      stats.cricket.visits > 0 ||
      stats.training.sessions > 0)

  const valPair = (a: string, b?: string) =>
    other ? (
      <span className="compare-value">
        <span>{a}</span>
        <span className="compare-secondary">{b ?? '–'}</span>
      </span>
    ) : (
      a
    )

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">{t('stats.title')}</h1>
        {layout === 'phone' ? (
          <Link to="/history" className="btn btn-secondary btn-sm">
            {t('nav.history')}
          </Link>
        ) : null}
      </div>

      {offline ? <OfflineBanner /> : null}

      {/* Filters */}
      <Card>
        <div className="stats-filters">
          <SegmentedControl
            ariaLabel={t('stats.rangeCustom')}
            value={preset}
            onChange={setPreset}
            options={[
              { value: 'today', label: t('stats.rangeToday') },
              { value: '7d', label: t('stats.range7d') },
              { value: '30d', label: t('stats.range30d') },
              { value: 'month', label: t('stats.rangeMonth') },
              { value: 'year', label: t('stats.rangeYear') },
              { value: 'all', label: t('stats.rangeAll') },
              { value: 'custom', label: t('stats.rangeCustom') },
            ]}
          />

          {preset === 'custom' ? (
            <div className="grid-2">
              <Field label={t('stats.from')} htmlFor="stats-from">
                <TextInput
                  id="stats-from"
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
              </Field>
              <Field label={t('stats.to')} htmlFor="stats-to">
                <TextInput
                  id="stats-to"
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </Field>
            </div>
          ) : null}

          <div className="stats-filter-row">
            <Field label={t('stats.player')} htmlFor="stats-player">
              <SelectInput
                id="stats-player"
                value={playerId}
                onChange={(e) => setPlayerId(e.target.value)}
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectInput>
            </Field>

            <Field label={t('stats.compareWith')} htmlFor="stats-compare">
              <SelectInput
                id="stats-compare"
                value={compareId}
                onChange={(e) => setCompareId(e.target.value)}
              >
                <option value="">{t('stats.noCompare')}</option>
                {players
                  .filter((p) => p.id !== playerId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </SelectInput>
            </Field>

            <Field label={t('stats.mode')} htmlFor="stats-mode">
              <SelectInput id="stats-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="">{t('common.all')}</option>
                <option value="x01">X01</option>
                <option value="cricket">Cricket</option>
              </SelectInput>
            </Field>

            <Field label={t('stats.context')} htmlFor="stats-context">
              <SelectInput
                id="stats-context"
                value={context}
                onChange={(e) => setContext(e.target.value)}
              >
                <option value="">{t('common.all')}</option>
                <option value="match">{t('stats.contextMatch')}</option>
                <option value="training">{t('stats.contextTraining')}</option>
              </SelectInput>
            </Field>

            <Field label={t('stats.opponent')} htmlFor="stats-opponent">
              <SelectInput
                id="stats-opponent"
                value={opponent}
                onChange={(e) => setOpponent(e.target.value)}
              >
                <option value="">{t('stats.allOpponents')}</option>
                {players
                  .filter((p) => p.id !== playerId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </SelectInput>
            </Field>
          </div>
        </div>
      </Card>

      {offline ? null : primaryQuery.isLoading ? (
        <LoadingState />
      ) : primaryQuery.isError ? (
        <ErrorState
          message={
            primaryQuery.error instanceof ApiError && primaryQuery.error.status === 404
              ? t('stats.privateError')
              : errorText(primaryQuery.error)
          }
          onRetry={() => void primaryQuery.refetch()}
        />
      ) : !stats || !hasData ? (
        <Card>
          <EmptyState title={t('stats.emptyTitle')} description={t('stats.emptyDesc')} />
        </Card>
      ) : (
        <>
          {compareId && compareQuery.isError ? (
            <div className="notice notice-warning">
              <span>
                {compareName}:{' '}
                {compareQuery.error instanceof ApiError && compareQuery.error.status === 404
                  ? t('stats.privateError')
                  : errorText(compareQuery.error)}
              </span>
            </div>
          ) : null}

          {/* KPI Tiles */}
          <div className="stats-kpi-grid">
            <StatTile
              label={t('stats.average')}
              value={valPair(fmtDec(stats.x01.average, 2), other ? fmtDec(other.x01.average, 2) : undefined)}
              highlight
            />
            <StatTile
              label={t('stats.first9')}
              value={valPair(fmtDec(stats.x01.first9, 2), other ? fmtDec(other.x01.first9, 2) : undefined)}
            />
            <StatTile
              label={t('stats.bestMatchAvg')}
              value={valPair(
                fmtDec(stats.x01.bestMatchAverage, 2),
                other ? fmtDec(other.x01.bestMatchAverage, 2) : undefined,
              )}
            />
            <StatTile
              label={t('stats.winRate')}
              value={valPair(fmtPct(stats.matches.winRate), other ? fmtPct(other.matches.winRate) : undefined)}
              sub={t('stats.matchesRecord', { won: stats.matches.won, lost: stats.matches.lost })}
            />
            <StatTile
              label={t('stats.highestVisit')}
              value={valPair(fmtInt(stats.x01.highestVisit), other ? fmtInt(other.x01.highestVisit) : undefined)}
              sub={`${t('stats.count180')}: ${fmtInt(stats.x01.count180)}`}
            />
            <StatTile
              label={t('stats.deviation')}
              value={valPair(fmtDec(stats.x01.deviation, 1), other ? fmtDec(other.x01.deviation, 1) : undefined)}
              sub={`${t('stats.highestOpening')}: ${fmtInt(stats.x01.highestOpening)}`}
            />
            <StatTile
              label={t('stats.bestLeg')}
              value={valPair(fmtInt(stats.legs.bestDarts), other ? fmtInt(other.legs.bestDarts) : undefined)}
              sub={`${t('stats.avgLeg')}: ${fmtDec(stats.legs.averageDarts, 1)} · ${t('stats.worstLeg')}: ${fmtInt(stats.legs.worstDarts)}`}
            />
            <StatTile
              label={t('stats.cricketMpr')}
              value={valPair(
                fmtDec(stats.cricket.marksPerRound, 2),
                other ? fmtDec(other.cricket.marksPerRound, 2) : undefined,
              )}
              sub={t('stats.cricketVisits', {
                visits: stats.cricket.visits,
                darts: stats.cricket.darts,
              })}
            />
          </div>

          {/* Trend + Score distribution charts */}
          <div className="stats-charts-grid">
            <Card>
              <div className="card-header">
                <h2 className="card-title">{t('stats.trendTitle')}</h2>
              </div>
              <TrendLineChart
                title={t('stats.trendTitle')}
                series={[
                  { name: primaryName, colorVar: '--chart-series-1', points: stats.trend },
                  ...(other ? [{ name: compareName, colorVar: '--chart-series-2', points: other.trend }] : []),
                ]}
              />
            </Card>

            <Card>
              <div className="card-header">
                <h2 className="card-title">{t('stats.rangesTitle')}</h2>
              </div>
              <RangeBarChart
                title={t('stats.rangesTitle')}
                series={[
                  { name: primaryName, colorVar: '--chart-series-1', ranges: stats.x01.ranges },
                  ...(other ? [{ name: compareName, colorVar: '--chart-series-2', ranges: other.x01.ranges }] : []),
                ]}
              />
            </Card>
          </div>

          {/* Checkout block + Doubles + Heatmap */}
          <div className="stats-charts-grid">
            <Card>
              <div className="stack">
                <h2 className="card-title">{t('stats.checkoutTitle')}</h2>

                <div className="grid-2">
                  <StatTile
                    label={t('stats.checkoutRate')}
                    value={valPair(
                      fmtPct(stats.checkout.rate),
                      other ? fmtPct(other.checkout.rate) : undefined,
                    )}
                    sub={t('stats.checkoutCoverage', {
                      recorded: stats.checkout.recordedVisits,
                      relevant: stats.checkout.relevantVisits,
                    })}
                    highlight
                  />
                  <StatTile
                    label={t('stats.checkoutHighest')}
                    value={valPair(
                      fmtInt(stats.checkout.highest),
                      other ? fmtInt(other.checkout.highest) : undefined,
                    )}
                    sub={`${t('stats.checkoutAverage')}: ${fmtDec(stats.checkout.average, 1)}`}
                  />
                </div>

                <div className="row-between muted" style={{ fontSize: 'var(--text-xs)' }}>
                  <span>
                    {t('stats.checkoutHits', {
                      hits: stats.checkout.recordedHits,
                      attempts: stats.checkout.recordedAttempts,
                    })}
                  </span>
                  <span>
                    {t('stats.checkoutCount')}: {fmtInt(stats.checkout.count)} · {t('stats.checkoutOver100')}:{' '}
                    {fmtInt(stats.checkout.over100)}
                  </span>
                </div>

                <div className="stack-sm">
                  <h3 className="field-label">{t('stats.doublesTitle')}</h3>
                  {stats.checkout.doubles.length === 0 ? (
                    <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
                      {t('stats.doublesEmpty')}
                    </p>
                  ) : (
                    <div className="doubles-list">
                      {stats.checkout.doubles
                        .slice()
                        .sort((a, b) => b.attempts - a.attempts)
                        .slice(0, 10)
                        .map((d) => {
                          const rate = d.attempts > 0 ? d.hits / d.attempts : 0
                          return (
                            <div key={d.segment} className="double-row">
                              <span style={{ fontWeight: 700 }}>{formatDoubleLabel(d.segment)}</span>
                              <div className="bar-track" aria-hidden="true">
                                <div className="bar-fill" style={{ width: `${Math.round(rate * 100)}%` }} />
                              </div>
                              <span style={{ textAlign: 'right' }}>
                                {d.hits}/{d.attempts} ({fmtPct(rate, 0)})
                              </span>
                            </div>
                          )
                        })}
                    </div>
                  )}
                </div>
              </div>
            </Card>

            <Card>
              <div className="stack">
                <div className="row-between">
                  <h2 className="card-title">{t('stats.heatmapTitle')}</h2>
                  {totalDetailedDarts > 0 ? (
                    <span className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
                      {t('stats.heatmapTotal', { count: totalDetailedDarts })}
                    </span>
                  ) : null}
                </div>

                {totalDetailedDarts === 0 ? (
                  <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
                    {t('stats.heatmapEmpty')}
                  </p>
                ) : (
                  <div className="stack-sm" style={{ alignItems: 'center' }}>
                    <Dartboard heatmap={stats.darts} maxWidth={320} />
                    {topDart ? (
                      <p className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
                        {t('stats.heatmapTop', {
                          code: formatDartLabel(topDart.code),
                          count: topDart.count,
                        })}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Opponents table */}
          <Card>
            <div className="card-header">
              <h2 className="card-title">{t('stats.opponentsTitle')}</h2>
              {opponent ? (
                <Button variant="ghost" size="sm" onClick={() => setOpponent('')}>
                  {t('stats.allOpponents')}
                </Button>
              ) : null}
            </div>
            {stats.opponents.length === 0 ? (
              <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
                {t('stats.opponentsEmpty')}
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('stats.opponentName')}</th>
                      <th className="num">{t('stats.opponentPlayed')}</th>
                      <th className="num">{t('stats.opponentWon')}</th>
                      <th className="num">{t('stats.opponentRate')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.opponents.map((opp) => (
                      <tr
                        key={opp.playerId}
                        className="clickable"
                        onClick={() => setOpponent(opp.playerId === opponent ? '' : opp.playerId)}
                      >
                        <td style={{ fontWeight: 600 }}>{opp.name}</td>
                        <td className="num">{fmtInt(opp.played)}</td>
                        <td className="num">{fmtInt(opp.won)}</td>
                        <td className="num">{fmtPct(opp.played > 0 ? opp.won / opp.played : null)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  )
}

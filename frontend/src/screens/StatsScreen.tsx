import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ApiError } from '../api/client'
import { api, type StatsFilter } from '../api/endpoints'
import type { PlayerStats, StatRecord } from '../api/types'
import type { ModeName } from '../engine'
import { useEquipment } from '../app/equipment'
import { usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { dayEnd, dayOf, dayStart } from '../ui/dates'
import { RangeBarChart } from '../ui/Charts'
import i18n from '../i18n'
import { errorText, fmtDate, fmtDec, fmtInt, fmtPct, NULL_DISPLAY } from '../ui/format'
import { IconChevronRight, IconFilter } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { modeName, modeOptions } from '../ui/modes'
import { Modal } from '../ui/Modal'
import {
  Block,
  Button,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  OfflineBanner,
  Section,
  SegmentedControl,
  SelectInput,
  TextInput,
} from '../ui/primitives'
import { CheckoutSection, DoublesSection, StatLines, type StatLine } from './stats/StatsSections'
import { HeatmapSection } from './stats/HeatmapSection'
import { HeadToHead } from './stats/HeadToHead'
import { LeadSection } from './stats/LeadSection'
import { Ranking } from './stats/Ranking'
import { ProgramsSection } from './stats/ProgramsSection'
import { SingleMatchStats } from './stats/SingleMatchStats'
import { TrainingSection } from './stats/TrainingSection'
import './StatsScreen.css'

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'year' | 'all' | 'custom'

function dateRangeFor(preset: DatePreset, customFrom: string, customTo: string): { from?: string; to?: string } {
  const now = new Date()
  if (preset === 'all') return {}
  if (preset === 'custom') {
    const out: { from?: string; to?: string } = {}
    if (customFrom) out.from = dayStart(customFrom)
    if (customTo) out.to = dayEnd(customTo)
    return out
  }
  if (preset === 'today') {
    return { from: dayStart(dayOf(now)) }
  }
  const start = new Date(now)
  if (preset === '7d') start.setDate(start.getDate() - 6)
  else if (preset === '30d') start.setDate(start.getDate() - 29)
  else if (preset === 'month') start.setDate(1)
  else if (preset === 'year') {
    start.setMonth(0, 1)
  }
  return { from: dayStart(dayOf(start)) }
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
  const [scope, setScope] = useState<'all' | 'match' | 'ranking'>('all')
  const [compareId, setCompareId] = useState<string>('')
  const [preset, setPreset] = useState<DatePreset>(() => (searchParams.has('equipment') ? 'all' : '30d'))
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [mode, setMode] = useState<string>('')
  const [context, setContext] = useState<string>('')
  const [opponent, setOpponent] = useState<string>('')
  const [equipment, setEquipment] = useState<string>(() => searchParams.get('equipment') ?? '')
  const [filterOpen, setFilterOpen] = useState(false)

  const equipmentQuery = useEquipment(!offline)
  const ownEquipment = playerId === me.playerId ? (equipmentQuery.data ?? []) : []

  /** Against somebody the figures of both belong next to each other, unless another comparison was chosen. */
  const chooseOpponent = (id: string) => {
    if (compareId === opponent) setCompareId(id)
    setOpponent(id)
  }

  // Nobody is compared with or plays against themselves.
  const choosePlayer = (id: string) => {
    setPlayerId(id)
    if (id === compareId) setCompareId('')
    if (id === opponent) setOpponent('')
    // Nobody is told what somebody else plays with.
    if (id !== me.playerId) setEquipment('')
  }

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
  const ownFilter = useMemo<StatsFilter>(() => (equipment ? { ...filter, equipment } : filter), [filter, equipment])

  const primaryQuery = useQuery({
    queryKey: ['stats', playerId, ownFilter],
    queryFn: ({ signal }) => api.stats(playerId, ownFilter, signal),
    enabled: scope === 'all' && !offline && Boolean(playerId),
  })

  // Compared with the opponent, both figures come from the matches against each other.
  const compareFilter = opponent && opponent === compareId ? { ...ownFilter, opponent: playerId } : filter
  const compareQuery = useQuery({
    queryKey: ['stats', compareId, compareFilter],
    queryFn: ({ signal }) => api.stats(compareId, compareFilter, signal),
    enabled: scope === 'all' && !offline && Boolean(compareId) && compareId !== playerId,
  })

  const primaryName = players.find((p) => p.id === playerId)?.name ?? me.name
  const compareName = players.find((p) => p.id === compareId)?.name ?? ''

  const stats = primaryQuery.data
  // An earlier answer is not shown any longer once the statistics have become private.
  const other = compareId && compareId !== playerId && !compareQuery.isError ? compareQuery.data : undefined

  const hasData = [stats, other].some(
    (s) =>
      s &&
      (s.matches.played > 0 || s.x01.visits > 0 || s.cricket.visits > 0 || s.programs.length > 0 || s.training.sessions > 0),
  )

  const periods: { value: DatePreset; label: string }[] = [
    { value: 'today', label: t('stats.rangeToday') },
    { value: '7d', label: t('stats.range7d') },
    { value: '30d', label: t('stats.range30d') },
    { value: 'month', label: t('stats.rangeMonth') },
    { value: 'year', label: t('stats.rangeYear') },
    { value: 'all', label: t('stats.rangeAll') },
    { value: 'custom', label: t('stats.rangeCustom') },
  ]
  const others = players.filter((p) => p.id !== playerId)

  const select = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: { value: string; label: string }[],
  ) => (
    <Field label={label} htmlFor={id}>
      <SelectInput id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </SelectInput>
    </Field>
  )
  const namesOf = (list: typeof players) => list.map((p) => ({ value: p.id, label: p.name }))
  const filters = (
    <>
      {select('stats-player', t('stats.player'), playerId, choosePlayer, namesOf(players))}
      {select('stats-compare', t('stats.compareWith'), compareId, setCompareId, [
        { value: '', label: t('stats.noCompare') },
        ...namesOf(others),
      ])}
      {select('stats-mode', t('stats.mode'), mode, setMode, [
        { value: '', label: t('common.all') },
        ...modeOptions(),
      ])}
      {select('stats-context', t('stats.context'), context, setContext, [
        { value: '', label: t('common.all') },
        { value: 'match', label: t('stats.contextMatch') },
        { value: 'training', label: t('stats.contextTraining') },
      ])}
      {select('stats-opponent', t('stats.opponent'), opponent, chooseOpponent, [
        { value: '', label: t('stats.allOpponents') },
        ...namesOf(others),
      ])}
      {ownEquipment.length > 0 ? select('stats-equipment', t('equipment.set'), equipment, setEquipment, [
        { value: '', label: t('equipment.allSets') },
        ...ownEquipment.map((e) => ({ value: e.id, label: e.name })),
      ]) : null}
    </>
  )
  // What the sheet is set to, so that nobody wonders about the figures below it.
  const chosen = [
    playerId !== me.playerId ? primaryName : '',
    other || compareName ? t('stats.comparedTo', { name: compareName }) : '',
    mode ? modeName(mode as ModeName) : '',
    context ? t(context === 'match' ? 'stats.contextMatch' : 'stats.contextTraining') : '',
    opponent ? t('stats.against', { name: players.find((p) => p.id === opponent)?.name ?? '' }) : '',
    ownEquipment.find((e) => e.id === equipment)?.name ?? '',
  ].filter(Boolean)

  const customRange =
    preset === 'custom' ? (
      <div className="grid-2">
        <Field label={t('stats.from')} htmlFor="stats-from">
          <TextInput id="stats-from" type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
        </Field>
        <Field label={t('stats.to')} htmlFor="stats-to">
          <TextInput id="stats-to" type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
        </Field>
      </div>
    ) : null

  return (
    <div className="page">
      <div className="stats-top">
        <div className="page-header wrap">
          <h1 className="page-title">{t('stats.title')}</h1>
          <SegmentedControl
            full={layout === 'phone'}
            ariaLabel={t('stats.scope')}
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: t('stats.scopeAll') },
              { value: 'match', label: t('stats.scopeMatch') },
              { value: 'ranking', label: t('stats.scopeRanking') },
            ]}
          />
        </div>

        {offline ? <OfflineBanner /> : null}

        {scope !== 'all' || offline ? null : layout === 'phone' ? (
          <>
            <div className="row">
              <SelectInput
                className="grow"
                aria-label={t('stats.range')}
                value={preset}
                onChange={(e) => setPreset(e.target.value as DatePreset)}
              >
                {periods.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </SelectInput>
              <Button onClick={() => setFilterOpen(true)}>
                <IconFilter size={20} />
                {t('stats.filter')}
              </Button>
            </div>
            {chosen.length > 0 ? <p className="small muted">{chosen.join(', ')}</p> : null}
            {customRange}
            <Modal open={filterOpen} onClose={() => setFilterOpen(false)} title={t('stats.filter')}>
              <div className="stack">
                {filters}
                <Button variant="primary" size="lg" full onClick={() => setFilterOpen(false)}>
                  {t('stats.show')}
                </Button>
              </div>
            </Modal>
          </>
        ) : (
          <>
            <SegmentedControl scroll ariaLabel={t('stats.range')} value={preset} onChange={setPreset} options={periods} />
            {customRange}
            <div className="filter-bar">{filters}</div>
          </>
        )}
      </div>

      {scope === 'match' ? (
        <SingleMatchStats offline={offline} />
      ) : scope === 'ranking' && !offline ? (
        <Ranking
          period={dateRangeFor(preset, customFrom, customTo)}
          periodFilter={
            <>
              {select('ranking-range', t('stats.range'), preset, (value) => setPreset(value as DatePreset), periods)}
              {customRange}
            </>
          }
          onPlayer={(id, chosenContext) => {
            choosePlayer(id)
            setCompareId('')
            setOpponent('')
            setMode('')
            setContext(chosenContext)
            setScope('all')
          }}
        />
      ) : offline ? null : primaryQuery.isLoading ? (
        <LoadingState />
      ) : primaryQuery.isError ? (
        <ErrorState message={failure(primaryQuery.error)} onRetry={() => void primaryQuery.refetch()} />
      ) : !stats || !hasData ? (
        <EmptyState title={t('stats.emptyTitle')} description={t('stats.emptyDesc')} />
      ) : (
        <>
          {compareId && compareQuery.isError ? (
            <Notice tone="warning">
              <span>
                {compareName}: {failure(compareQuery.error)}
              </span>
            </Notice>
          ) : null}
          <Report
            stats={stats}
            name={primaryName}
            other={other}
            otherName={compareName}
            onOpponent={(id) => chooseOpponent(id === opponent ? '' : id)}
            opponent={opponent}
            versus={
              stats.opponents.some((o) => o.playerId === opponent) ? (
                <HeadToHead
                  record={stats.opponents.find((o) => o.playerId === opponent)!}
                  name={primaryName}
                  modes={stats.modes}
                  otherModes={compareId === opponent ? other?.modes : undefined}
                  matches={playerId === me.playerId ? { ...ownFilter, context: 'match', status: 'finished', counted: '1' } : undefined}
                />
              ) : null
            }
          />
        </>
      )}

      {/* Not before the rest: it would move from under the finger. */}
      {scope === 'all' && !offline && stats ? (
        <Block className="block-rows">
          <Link to={playerId === me.playerId ? '/achievements' : `/achievements?player=${playerId}`} className="nav-row">
            <span className="grow">{playerId === me.playerId ? t('achievements.titleOwn') : t('achievements.title')}</span>
            <IconChevronRight size={18} />
          </Link>
        </Block>
      ) : null}
    </div>
  )
}

function failure(error: unknown): string {
  return error instanceof ApiError && error.status === 404 ? i18n.t('stats.privateError') : errorText(error)
}

const rate = (won: number, lost: number) => fmtPct(won + lost > 0 ? won / (won + lost) : null)

function Report({
  stats,
  name,
  other,
  otherName,
  onOpponent,
  opponent,
  versus,
}: {
  stats: PlayerStats
  name: string
  other?: PlayerStats
  otherName: string
  onOpponent: (id: string) => void
  opponent: string
  /** Stands first when an opponent is chosen. */
  versus: ReactNode
}) {
  const { t } = useTranslation()
  const line = (label: string, format: (s: PlayerStats) => string, sub?: ReactNode): StatLine => ({
    label,
    value: format(stats),
    other: other && format(other),
    sub,
  })
  const players = [{ name, stats }, ...(other ? [{ name: otherName, stats: other }] : [])]
  /** The day a best value is from, with the way to the match. Next to another player it would say too little. */
  const reached = (record: StatRecord | null) => {
    if (!record || other) return undefined
    const day = fmtDate(record.date)
    return record.matchId ? <Link to={`/history?match=${record.matchId}`}>{day}</Link> : day
  }
  const { matches } = stats
  const modes = [
    ...stats.modes.toSorted((a, b) => b.played - a.played),
    ...(other?.modes ?? []).filter((o) => stats.modes.every((m) => m.mode !== o.mode)).map((o) => ({ ...o, played: 0, won: 0 })),
  ]
  const x01 = stats.x01.visits > 0 || (other?.x01.visits ?? 0) > 0
  const cricket = stats.cricket.visits > 0 || (other?.cricket.visits ?? 0) > 0

  return (
    <>
      {versus}
      {x01 || cricket ? <LeadSection players={players} /> : null}

      <div className="stats-parts">
        {x01 ? (
          <Section title={t('stats.scoring')}>
            <StatLines
              names={[name, otherName]}
              lines={[
                line(t('stats.first9'), (s) => fmtDec(s.x01.first9, 2)),
                line(t('stats.bestMatchAvg'), (s) => fmtDec(s.x01.bestMatchAverage, 2), reached(stats.records.average)),
                line(t('stats.highestVisit'), (s) => fmtInt(s.x01.highestVisit), reached(stats.records.visit)),
                line(t('stats.count180'), (s) => fmtInt(s.x01.count180)),
                line(t('stats.highestOpening'), (s) => fmtInt(s.x01.highestOpening)),
                line(t('stats.deviation'), (s) => fmtDec(s.x01.deviation, 1), t('stats.deviationHint')),
                line(t('stats.dartsThrown'), (s) => fmtInt(s.x01.darts)),
              ]}
            />
          </Section>
        ) : null}
        {x01 ? (
          <CheckoutSection
            checkout={stats.checkout}
            other={other?.checkout}
            names={[name, otherName]}
            highestOn={reached(stats.records.checkout)}
          />
        ) : null}
        {x01 || cricket || players.some((p) => p.stats.matches.played > 0) ? (
          <Section title={t('stats.results')}>
            <StatLines
              names={[name, otherName]}
              lines={[
                line(
                  t('stats.winRate'),
                  (s) => fmtPct(s.matches.winRate),
                  t('stats.matchesRecord', { won: matches.won, lost: matches.lost }),
                ),
                line(
                  t('stats.legRate'),
                  (s) => rate(s.matches.legsWon, s.matches.legsLost),
                  t('stats.matchesRecord', { won: matches.legsWon, lost: matches.legsLost }),
                ),
                // With one set per match they say the same as the matches.
                ...(players.some(({ stats: { matches: m } }) => m.setsWon + m.setsLost > m.played)
                  ? [
                      line(
                        t('stats.setRate'),
                        (s) => rate(s.matches.setsWon, s.matches.setsLost),
                        t('stats.matchesRecord', { won: matches.setsWon, lost: matches.setsLost }),
                      ),
                    ]
                  : []),
                line(
                  t('stats.streak'),
                  (s) => (s.matches.played > 0 ? fmtInt(s.matches.bestStreak) : NULL_DISPLAY),
                  matches.currentStreak > 0 ? t('stats.streakNow', { count: matches.currentStreak }) : undefined,
                ),
                line(
                  t('stats.bestLeg'),
                  (s) => fmtInt(s.legs.bestDarts),
                  <>
                    {t('stats.inDarts')}
                    {stats.records.leg && !other ? <>, {reached(stats.records.leg)}</> : null}
                  </>,
                ),
                line(t('stats.avgLeg'), (s) => fmtDec(s.legs.averageDarts, 1)),
                line(t('stats.worstLeg'), (s) => fmtInt(s.legs.worstDarts)),
                ...(cricket && x01
                  ? [
                      line(
                        t('stats.cricketMpr'),
                        (s) => fmtDec(s.cricket.marksPerRound, 2),
                        t('stats.cricketVisits', { visits: stats.cricket.visits, darts: stats.cricket.darts }),
                      ),
                    ]
                  : []),
              ]}
            />
          </Section>
        ) : null}
        {x01 ? <DoublesSection checkout={stats.checkout} /> : null}
        {x01 ? (
          <Section title={t('stats.rangesTitle')}>
            <RangeBarChart title={t('stats.rangesTitle')} series={players.map((p) => ({ name: p.name, ranges: p.stats.x01.ranges }))} />
          </Section>
        ) : null}
        {players.some((p) => p.stats.training.sessions > 0) ? (
          <TrainingSection training={stats.training} other={other?.training} names={[name, otherName]} />
        ) : null}
        {stats.programs.length > 0 ? <ProgramsSection programs={stats.programs} other={other?.programs} /> : null}
      </div>

      <HeatmapSection
        players={players.map((p) => ({
          name: p.name,
          darts: p.stats.darts,
          offTarget: p.stats.offTarget,
          doubles: p.stats.checkout.doubles,
        }))}
      />

      {!opponent && (stats.opponents.length > 0 || modes.length > 1) ? (
        <div className="stats-rivals">
          {stats.opponents.length > 0 ? (
            <Section title={t('stats.opponentsTitle')}>
              <div className="table-wrap" role="region" aria-label={t('stats.opponentsTitle')} tabIndex={0}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('stats.opponentName')}</th>
                      <th className="num">{t('stats.opponentPlayed')}</th>
                      <th className="num">{t('stats.opponentRecord')}</th>
                      <th className="num">{t('stats.opponentRate')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.opponents.map((opp) => (
                      <tr key={opp.playerId}>
                        <td>
                          <button type="button" className="link" onClick={() => onOpponent(opp.playerId)}>
                            {opp.name}
                          </button>
                        </td>
                        <td className="num">{fmtInt(opp.played)}</td>
                        <td className="num">{`${opp.won} : ${fmtInt(opp.lost)}`}</td>
                        <td className="num">{fmtPct(opp.played > 0 ? opp.won / opp.played : null, 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          ) : null}
          {modes.length > 1 ? (
            <Section title={t('stats.modesTitle')}>
              <StatLines
                names={[name, otherName]}
                lines={modes.map((m) => {
                  const theirs = other?.modes.find((o) => o.mode === m.mode)
                  return {
                    label: modeName(m.mode as ModeName),
                    sub: t('stats.matchesRecord', { won: m.won, lost: m.played - m.won }),
                    value: fmtPct(m.played > 0 ? m.won / m.played : null, 0),
                    other: other && fmtPct(theirs ? theirs.won / theirs.played : null, 0),
                  }
                })}
              />
            </Section>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

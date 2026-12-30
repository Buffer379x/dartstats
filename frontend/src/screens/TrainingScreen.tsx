import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import type { Player } from '../api/types'
import { useMe, useSession } from '../app/session'
import type { CricketVariant, GameConfig, SegmentRule } from '../engine'
import { loadAllLocal, toListItem } from '../match/localMatch'
import { startMatch } from '../match/startMatch'
import { errorText, fmtDate, fmtDec, fmtInt } from '../ui/format'
import { IconChevronRight, IconTraining } from '../ui/icons'
import { formatModeShort, mergeMatchLists } from '../ui/matchHelpers'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  OfflineBanner,
  SegmentedControl,
  StatTile,
  TextInput,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import './NewMatch.css'

export function TrainingScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const navigate = useNavigate()
  const toast = useToast()
  const offline = state.status === 'ready' && state.offline

  const [mode, setMode] = useState<'x01' | 'cricket'>('x01')
  const [x01Start, setX01Start] = useState<'301' | '501' | '701' | 'custom'>('501')
  const [customStart, setCustomStart] = useState('501')
  const [inRule, setInRule] = useState<SegmentRule>('straight')
  const [outRule, setOutRule] = useState<SegmentRule>('double')
  const [cricketVariant, setCricketVariant] = useState<CricketVariant>('noscore')
  const [legs, setLegs] = useState(3)
  const [starting, setStarting] = useState(false)

  const statsQuery = useQuery({
    queryKey: ['stats', me.playerId, 'training'],
    queryFn: ({ signal }) => api.stats(me.playerId, { context: 'training' }, signal),
    enabled: !offline,
  })

  const localQuery = useQuery({
    queryKey: ['local-matches'],
    queryFn: loadAllLocal,
    networkMode: 'always',
  })

  const historyQuery = useQuery({
    queryKey: ['matches', 'training'],
    queryFn: ({ signal }) => api.matches({ context: 'training' }, signal),
    enabled: !offline,
  })

  const history = useMemo(() => {
    const local = (localQuery.data ?? [])
      .map(toListItem)
      .filter((m) => m.context === 'training')
    return mergeMatchLists(local, historyQuery.data?.data ?? [])
  }, [localQuery.data, historyQuery.data])

  const startNum = x01Start === 'custom' ? Number.parseInt(customStart, 10) : Number.parseInt(x01Start, 10)
  const validStart = mode === 'cricket' || (Number.isInteger(startNum) && startNum >= 2 && startNum <= 9999)

  const handleStart = async () => {
    if (!validStart) return
    setStarting(true)
    try {
      const config: GameConfig =
        mode === 'x01'
          ? {
              mode: 'x01',
              start: startNum,
              in: inRule,
              out: outRule,
              format: { type: 'first_to', legs, sets: 1 },
            }
          : {
              mode: 'cricket',
              variant: cricketVariant,
              format: { type: 'first_to', legs, sets: 1 },
            }
      const selfPlayer: Player = {
        id: me.playerId,
        name: me.name,
        userId: me.id,
        type: 'user',
        isMe: true,
        canManage: false,
        archived: false,
      }
      const id = await startMatch({
        me,
        config,
        context: 'training',
        sides: [{ name: null, players: [selfPlayer] }],
      })
      navigate(`/match/${id}`)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">{t('training.title')}</h1>
      </div>

      {offline ? <OfflineBanner /> : null}

      {/* Summary tiles */}
      {!offline && statsQuery.data ? (
        <div className="grid-auto">
          <StatTile label={t('training.sessions')} value={fmtInt(statsQuery.data.training.sessions)} highlight />
          <StatTile label={t('training.minutes')} value={fmtInt(statsQuery.data.training.minutes)} />
          <StatTile label={t('stats.average')} value={fmtDec(statsQuery.data.x01.average, 2)} />
          <StatTile label={t('stats.cricketMpr')} value={fmtDec(statsQuery.data.cricket.marksPerRound, 2)} />
        </div>
      ) : null}

      <div className="setup-layout">
        <Card>
          <div className="stack">
            <SegmentedControl
              full
              ariaLabel={t('newMatch.mode')}
              value={mode}
              onChange={setMode}
              options={[
                { value: 'x01', label: t('training.soloX01') },
                { value: 'cricket', label: t('training.soloCricket') },
              ]}
            />

            {mode === 'x01' ? (
              <>
                <div className="mode-chips" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
                  {(['301', '501', '701', 'custom'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className="chip-btn"
                      aria-pressed={x01Start === opt}
                      onClick={() => setX01Start(opt)}
                    >
                      {opt === 'custom' ? 'X01' : opt}
                    </button>
                  ))}
                </div>

                {x01Start === 'custom' ? (
                  <Field label={t('newMatch.customStart')} htmlFor="training-custom-start">
                    <TextInput
                      id="training-custom-start"
                      type="number"
                      inputMode="numeric"
                      min={2}
                      max={9999}
                      value={customStart}
                      onChange={(e) => setCustomStart(e.target.value)}
                    />
                  </Field>
                ) : null}

                <div className="grid-2">
                  <Field label={t('newMatch.inRule')}>
                    <SegmentedControl
                      full
                      ariaLabel={t('newMatch.inRule')}
                      value={inRule}
                      onChange={setInRule}
                      options={[
                        { value: 'straight', label: t('newMatch.straight') },
                        { value: 'double', label: t('newMatch.double') },
                        { value: 'master', label: t('newMatch.master') },
                      ]}
                    />
                  </Field>
                  <Field label={t('newMatch.outRule')}>
                    <SegmentedControl
                      full
                      ariaLabel={t('newMatch.outRule')}
                      value={outRule}
                      onChange={setOutRule}
                      options={[
                        { value: 'straight', label: t('newMatch.straight') },
                        { value: 'double', label: t('newMatch.double') },
                        { value: 'master', label: t('newMatch.master') },
                      ]}
                    />
                  </Field>
                </div>
              </>
            ) : (
              <Field label={t('newMatch.cricketVariant')}>
                <SegmentedControl
                  full
                  ariaLabel={t('newMatch.cricketVariant')}
                  value={cricketVariant}
                  onChange={setCricketVariant}
                  options={[
                    { value: 'noscore', label: t('newMatch.noscore') },
                    { value: 'standard', label: t('newMatch.standard') },
                  ]}
                />
              </Field>
            )}

            <Field label={t('newMatch.legs')}>
              <div className="stepper">
                <Button variant="secondary" size="sm" disabled={legs <= 1} onClick={() => setLegs((v) => v - 1)}>
                  −
                </Button>
                <span className="stepper-val">{legs}</span>
                <Button variant="secondary" size="sm" disabled={legs >= 99} onClick={() => setLegs((v) => v + 1)}>
                  +
                </Button>
              </div>
            </Field>

            <Button
              variant="primary"
              size="lg"
              full
              disabled={!validStart || starting}
              onClick={handleStart}
            >
              <IconTraining size={18} />
              {starting ? t('newMatch.starting') : t('training.startSession')}
            </Button>
          </div>
        </Card>

        {/* Training history */}
        <section className="stack-sm">
          <h2 className="section-title">{t('training.history')}</h2>
          {historyQuery.isLoading && history.length === 0 ? (
            <LoadingState />
          ) : historyQuery.isError && history.length === 0 ? (
            <ErrorState message={errorText(historyQuery.error)} onRetry={() => void historyQuery.refetch()} />
          ) : history.length === 0 ? (
            <Card>
              <EmptyState title={t('training.history')} description={t('training.emptyHistory')} />
            </Card>
          ) : (
            <Card className="card-list">
              {history.slice(0, 12).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="list-row"
                  onClick={() => navigate(m.status === 'live' ? `/match/${m.id}` : `/history?match=${m.id}`)}
                >
                  <div className="stack-sm" style={{ gap: 2 }}>
                    <span style={{ fontWeight: 600 }}>{formatModeShort(m.config)}</span>
                    <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                      {fmtDate(m.startedAt)}
                    </span>
                  </div>
                  <div className="row">
                    <Badge tone={m.status === 'live' ? 'primary' : 'neutral'}>
                      {m.status === 'live'
                        ? t('history.statusLive')
                        : `${m.sides[0]?.legsWon ?? 0} ${t('match.legsShort')}`}
                    </Badge>
                    <IconChevronRight size={18} style={{ color: 'var(--text-muted)' }} />
                  </div>
                </button>
              ))}
            </Card>
          )}
        </section>
      </div>
    </div>
  )
}

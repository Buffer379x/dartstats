import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import type { Player } from '../api/types'
import { useMe, useSession } from '../app/session'
import { loadAllLocal, toListItem, unsyncedIds } from '../match/localMatch'
import { validateSetup } from '../engine'
import { drawn, startMatch } from '../match/startMatch'
import { ADVICE_DAYS, adviceFrom } from '../training/advice'
import { AdviceList } from '../training/AdviceList'
import { ProgramDialog } from '../training/ProgramDialog'
import { ProgramList } from '../training/ProgramList'
import { usePrograms } from '../training/programs'
import { dayOf, dayStart } from '../ui/dates'
import { errorText, fmtDay, fmtDec, fmtInt } from '../ui/format'
import { mergeMatchLists } from '../ui/matchHelpers'
import { formatResult, isSameSetup, programKey } from '../ui/modes'
import { Button, ErrorState, Figure, LoadingState, OfflineBanner, Section } from '../ui/primitives'
import { PageHeader } from '../ui/PageHeader'
import { useToast } from '../ui/Toast'
import { useWaited } from '../ui/useWaited'
import { MatchRow } from './MatchRow'
import { GameFields } from './setup/GameFields'
import { setupOf, useGameSetup } from './setup/useGameSetup'

export function TrainingScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const navigate = useNavigate()
  const toast = useToast()
  const offline = state.status === 'ready' && state.offline

  const { game, config, change } = useGameSetup(undefined, 1, { variant: 'noscore' })
  const [starting, setStarting] = useState(false)
  const programs = usePrograms()
  const known = programs.find((p) => isSameSetup(p.config, config)) ?? null
  // The one that was chosen last: whoever changes it will want to save it under the same name.
  const [chosen, setChosen] = useState('')
  const [naming, setNaming] = useState(false)

  const statsQuery = useQuery({
    queryKey: ['stats', me.playerId, 'training'],
    queryFn: ({ signal }) => api.stats(me.playerId, { context: 'training' }, signal),
    enabled: !offline,
  })

  // Training alone or a whole match: every dart in X01 tells something about what is missing.
  const [since] = useState(() => {
    const day = new Date()
    // Today is the last one of them. By the calendar, because not every day has 24 hours.
    day.setDate(day.getDate() - ADVICE_DAYS + 1)
    return dayStart(dayOf(day))
  })
  const adviceQuery = useQuery({
    queryKey: ['stats', me.playerId, 'advice', since],
    queryFn: ({ signal }) => api.stats(me.playerId, { mode: 'x01', from: since }, signal),
    enabled: !offline,
  })
  const waited = useWaited()
  // Once the form can be used nothing is put above it any more.
  const [late, setLate] = useState(false)
  if (waited && adviceQuery.isLoading && !late) setLate(true)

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
    return mergeMatchLists(local, historyQuery.data?.data ?? [], unsyncedIds(localQuery.data ?? []))
  }, [localQuery.data, historyQuery.data])

  const validStart = useMemo(() => {
    try {
      validateSetup(drawn(config, 1), [{ members: [me.playerId] }])
      return true
    } catch {
      return false
    }
  }, [config, me.playerId])

  const handleStart = async () => {
    if (!validStart) return
    setStarting(true)
    try {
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

  const stats = statsQuery.data
  const before = stats?.programs?.find((p) => programKey(p.config) === programKey(config))

  const advice = adviceQuery.data ? (
    <AdviceList advice={adviceFrom(adviceQuery.data)} config={config} onChoose={(chosen) => change(setupOf(chosen))} />
  ) : null

  return (
    <div className="page">
      <PageHeader title={t('training.title')} />

      {offline ? <OfflineBanner /> : null}

      <div className="setup">
        <div className="setup-side" style={adviceQuery.isLoading && !waited ? { visibility: 'hidden' } : undefined}>
          {programs.length > 0 ? (
            <ProgramList
              programs={programs}
              config={config}
              onChoose={(program) => {
                setChosen(program.name)
                change(setupOf(program.config))
              }}
            />
          ) : null}
          {late ? null : advice}
          <Section title={t('training.choose')} topic="training">
          <GameFields solo game={game} onChange={change} />
          {before && before.best !== null ? (
            <p data-testid="program-best">
              {t('modes.bestOn', { best: formatResult(config, before.best), date: fmtDay(before.bestAt!) })}
            </p>
          ) : null}
          <Button variant="primary" size="lg" full disabled={!validStart || starting} onClick={handleStart}>
            {starting ? t('newMatch.starting') : t('training.startSession')}
          </Button>
          {offline || !validStart ? null : (
            <Button full onClick={() => setNaming(true)}>
              {t(known ? 'programs.edit' : 'programs.save')}
            </Button>
          )}
          </Section>
          {late ? advice : null}
        </div>

        <Section title={t('training.history')} topic="training">
          {stats && stats.training.sessions > 0 ? (
            <div className="figures">
              <Figure label={t('training.sessions')} value={fmtInt(stats.training.sessions)} />
              <Figure label={t('training.minutes')} value={fmtInt(stats.training.minutes)} />
              {stats.x01.visits > 0 ? <Figure label={t('stats.average')} value={fmtDec(stats.x01.average, 2)} /> : null}
              {stats.cricket.visits > 0 ? (
                <Figure label={t('stats.cricketMpr')} value={fmtDec(stats.cricket.marksPerRound, 2)} />
              ) : null}
            </div>
          ) : null}
          {historyQuery.isLoading && history.length === 0 ? (
            <LoadingState />
          ) : historyQuery.isError && history.length === 0 ? (
            <ErrorState message={errorText(historyQuery.error)} onRetry={() => void historyQuery.refetch()} />
          ) : history.length === 0 ? (
            <p className="muted">{t('training.emptyHistory')}</p>
          ) : (
            <div className="list">
              {history.slice(0, 12).map((m) => (
                <MatchRow
                  key={m.id}
                  match={m}
                  inTraining
                  onClick={() => navigate(m.status === 'live' ? `/match/${m.id}` : `/history?match=${m.id}`)}
                />
              ))}
            </div>
          )}
        </Section>
      </div>
      {naming ? (
        <ProgramDialog
          programs={programs}
          config={config}
          known={known}
          name={known?.name ?? chosen}
          onClose={(name) => {
            setNaming(false)
            setChosen(name)
          }}
        />
      ) : null}
    </div>
  )
}

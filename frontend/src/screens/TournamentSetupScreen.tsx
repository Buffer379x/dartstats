import { useMemo, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { api } from '../api/endpoints'
import type { Player, Tournament, TournamentKind } from '../api/types'
import { useCreateGuest, usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { EngineError, validateSetup } from '../engine'
import i18n from '../i18n'
import { errorText, fmtDate } from '../ui/format'
import { IconArrowUp, IconClose, IconPlus, IconShuffle } from '../ui/icons'
import { PageHeader } from '../ui/PageHeader'
import {
  Block, Button, ErrorState, Field, LoadingState, Notice, OfflineBanner, Section, SegmentedControl, TextInput, Toggle,
} from '../ui/primitives'
import { shuffled } from '../ui/shuffled'
import { useToast } from '../ui/Toast'
import { GameFields } from './setup/GameFields'
import { useGameSetup } from './setup/useGameSetup'
import { matchCount, matchesOf, openFixtures } from './tournament/rounds'
import './tournament/Tournament.css'

const MOST: Record<TournamentKind, number> = { knockout: 32, league: 16 }

/** A new one, or the next season of a league with the same rules and players. */
export function TournamentSetupScreen() {
  const me = useMe()
  const [params] = useSearchParams()
  const previous = params.get('previous')
  const query = useQuery({
    queryKey: ['tournaments', me.id, previous],
    queryFn: ({ signal }) => api.tournament(previous!, signal),
    enabled: previous !== null,
  })
  const players = usePlayers()
  if (previous === null) return <TournamentSetup key={null} />
  if (query.data && players.data) return <TournamentSetup key={previous} previous={query.data} available={players.data} />
  const failed = query.isError ? query : players.isError ? players : null
  return (
    <div className="page">
      <PageHeader title={i18n.t('tournament.nextSeason')} back={`/tournaments/${previous}`} />
      {failed ? <ErrorState message={errorText(failed.error)} onRetry={() => void failed.refetch()} /> : <LoadingState />}
    </div>
  )
}

function TournamentSetup({ previous, available = [] }: { previous?: Tournament; available?: Player[] }) {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const navigate = useNavigate()
  const queries = useQueryClient()
  const toast = useToast()
  const playersQuery = usePlayers()
  const createGuest = useCreateGuest()
  const offline = state.status === 'ready' && state.offline

  const [id] = useState(() => crypto.randomUUID())
  const [name, setName] = useState(() => previous?.name ?? t('tournament.defaultName', { date: fmtDate(new Date().toISOString()) }))
  const [kind, setKind] = useState<TournamentKind>(previous?.kind ?? 'knockout')
  const [third, setThird] = useState(false)
  const [twice, setTwice] = useState(previous ? matchesOf(previous) > matchCount('league', previous.entrants.length, { twice: false, third: false }) : false)
  const [pairs, setPairs] = useState(previous?.entrants[0].members.length === 2)
  const [gone] = useState(() => previous?.entrants.flatMap((e) => e.members).filter((m) => !available.some((p) => p.id === m.playerId && !p.archived)) ?? [])
  // A pair that has lost somebody is left out as a whole. Otherwise all the following ones would be mixed up.
  const [chosen, setChosen] = useState<string[]>(() =>
    previous?.entrants.filter((e) => !e.members.some((m) => gone.includes(m))).flatMap((e) => e.members.map((m) => m.playerId)) ?? [me.playerId])
  const [guestName, setGuestName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { game, config, change } = useGameSetup(previous?.config, 2, previous ? {} : { legs: 2 })

  const open = previous ? openFixtures(previous) : 0

  const players = useMemo(() => (playersQuery.data ?? []).filter((p) => !p.archived), [playersQuery.data])
  const line = chosen.flatMap((playerId) => players.find((p) => p.id === playerId) ?? [])
  const free = players.filter((p) => !chosen.includes(p.id))
  const size = pairs ? 2 : 1
  const entrants = line.length / size

  const invalid = useMemo<string | null>(() => {
    if (!Number.isInteger(entrants)) return t('tournament.odd')
    if (entrants < 2) return t('tournament.tooFew')
    if (entrants > MOST[kind]) return t('tournament.tooMany', { count: MOST[kind] })
    try {
      validateSetup(config, [{ members: ['a'] }, { members: ['b'] }])
      return null
    } catch (err) {
      return err instanceof EngineError ? errorText(err) : t('errors.invalid_config')
    }
  }, [entrants, kind, config, t])

  const addGuest = async (e: FormEvent) => {
    e.preventDefault()
    if (!guestName.trim()) return
    setBusy(true)
    try {
      const guest = await createGuest(guestName)
      setGuestName('')
      setChosen((prev) => [...prev, guest.id])
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const tournament = await api.createTournament({
        id,
        name: name.trim(),
        kind,
        config,
        entrants: Array.from({ length: entrants }, (_, i) => ({ name: null, playerIds: line.slice(i * size, (i + 1) * size).map((p) => p.id) })),
        ...(previous ? { previous: previous.id } : {}),
        ...(kind === 'league' ? { times: twice ? 2 : 1 } : { third: third && entrants >= 4 }),
      })
      queries.setQueryData(['tournaments', me.id, id], tournament)
      // The season before has just ended.
      void queries.invalidateQueries({ queryKey: ['tournaments', me.id], refetchType: 'none' })
      navigate(`/tournaments/${id}`, { replace: true })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const moveUp = (i: number) => setChosen(() => {
    const next = line.map((p) => p.id)
    ;[next[i - 1], next[i]] = [next[i], next[i - 1]]
    return next
  })

  return (
    <div className="page setup-page">
      <PageHeader title={t(previous ? 'tournament.nextSeason' : 'tournament.new')} back={previous ? `/tournaments/${previous.id}` : '/tournaments'} />
      {offline ? <OfflineBanner message={t('tournament.needsConnection')} /> : null}
      <div className="setup">
        <div className="stack">
          <Field label={t('tournament.name')} htmlFor="tournament-name">
            <TextInput id="tournament-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Section title={t('tournament.kind')}>
            <div className="stack">
              {previous ? null : (
                <SegmentedControl
                  full
                  ariaLabel={t('tournament.kind')}
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: 'knockout', label: t('tournament.knockout') },
                    { value: 'league', label: t('tournament.league') },
                  ]}
                />
              )}
              <p className="muted">
                {previous && open > 0
                  ? t('tournament.nextSeasonOpen', { season: previous.season, count: open })
                  : t(kind === 'knockout' ? 'tournament.knockoutHint' : 'tournament.leagueHint')}
              </p>
              {kind === 'league' ? (
                <Block className="block-rows">
                  <Toggle id="tournament-twice" label={t('tournament.twice')} checked={twice} onChange={setTwice} />
                </Block>
              ) : entrants >= 4 ? (
                <Block className="block-rows">
                  <Toggle id="tournament-third" label={t('tournament.third')} checked={third} onChange={setThird} />
                </Block>
              ) : null}
            </div>
          </Section>
          <Section title={t('newMatch.game')}>
            <GameFields game={game} onChange={change} sideCount={2} legGames />
          </Section>
        </div>

        <div className="setup-side">
          <Section
            title={t('newMatch.participants')}
            aside={
              line.length > 1 ? (
                <Button variant="ghost" size="sm" className="aside-btn" onClick={() => setChosen(shuffled(line.map((p) => p.id)))}>
                  <IconShuffle size={18} />
                  {t('tournament.draw')}
                </Button>
              ) : null
            }
          >
            {playersQuery.isLoading ? (
              <LoadingState />
            ) : playersQuery.isError ? (
              <ErrorState message={errorText(playersQuery.error)} onRetry={() => void playersQuery.refetch()} />
            ) : (
              <div className="stack">
                <Block className="block-rows">
                  <Toggle id="tournament-pairs" label={t('tournament.pairs')} checked={pairs} onChange={setPairs} />
                  {line.map((p, i) => (
                    <div key={p.id} className={`lineup-row ${pairs && i % 2 === 1 ? 'pair-second' : ''}`}>
                      <span className="grow">
                        <span className="lineup-name truncate">{pairs ? p.name : `${i + 1}. ${p.name}`}</span>
                        {pairs && i % 2 === 0 ? <span className="small muted">{t('newMatch.teamName', { index: i / 2 + 1 })}</span> : null}
                      </span>
                      {i > 0 ? (
                        <Button variant="ghost" iconOnly aria-label={t('newMatch.moveUp', { name: p.name })} onClick={() => moveUp(i)}>
                          <IconArrowUp size={20} />
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        iconOnly
                        aria-label={t('newMatch.remove', { name: p.name })}
                        onClick={() => setChosen((prev) => prev.filter((x) => x !== p.id))}
                      >
                        <IconClose size={20} />
                      </Button>
                    </div>
                  ))}
                </Block>
                {gone.length > 0 ? <p className="small muted">{t('tournament.gone', { names: gone.map((m) => m.name).join(', ') })}</p> : null}
                {line.length > 1 && (pairs || kind === 'knockout') ? (
                  <p className="small muted">{t(pairs ? 'tournament.pairsHint' : 'tournament.seeds')}</p>
                ) : null}
                {free.length > 0 ? (
                  <Field label={t('newMatch.addPlayer')}>
                    <div className="player-pool">
                      {free.map((p) => (
                        <button key={p.id} type="button" className="chip" onClick={() => setChosen((prev) => [...prev, p.id])}>
                          <span className="grow truncate">{p.name}</span>
                          {p.type === 'guest' ? <span className="small muted">{t('common.guest')}</span> : null}
                          <IconPlus size={16} />
                        </button>
                      ))}
                    </div>
                  </Field>
                ) : null}
                <form className="row" onSubmit={addGuest}>
                  <TextInput
                    aria-label={t('newMatch.guestNamePlaceholder')}
                    placeholder={t('newMatch.guestNamePlaceholder')}
                    maxLength={100}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    disabled={busy}
                  />
                  <Button type="submit" disabled={busy || !guestName.trim()}>
                    {t('newMatch.addGuest')}
                  </Button>
                </form>
              </div>
            )}
          </Section>

          <div className="setup-start">
            {error ? (
              <Notice tone="danger" role="alert">
                <span>{error}</span>
              </Notice>
            ) : playersQuery.isLoading ? null : (
              <p className="small muted" role="status">
                {invalid ?? t('tournament.matches', { count: matchCount(kind, entrants, { twice, third }) })}
              </p>
            )}
            <Button variant="primary" size="lg" full disabled={Boolean(invalid) || !name.trim() || busy || offline || playersQuery.isLoading} onClick={() => void create()}>
              {t(previous ? 'tournament.startSeason' : 'tournament.create')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

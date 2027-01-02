import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Fixture, Player, Standing, Tournament } from '../api/types'
import { usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { loadAllLocal } from '../match/localMatch'
import { startMatch } from '../match/startMatch'
import { errorText, fmtInt } from '../ui/format'
import { IconTrophy } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { formatConfigSummary, sideDisplayName } from '../ui/matchHelpers'
import { formatPlace } from '../ui/modes'
import { Modal } from '../ui/Modal'
import { PageHeader } from '../ui/PageHeader'
import { Block, Button, ErrorState, LoadingState, OfflineBanner, Section, SegmentedControl } from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { FixtureBox } from './tournament/FixtureBox'
import { FixtureDialog } from './tournament/FixtureDialog'
import { TournamentRow } from './TournamentsScreen'
import { entrantName, isMatchOf, isReady, openFixtures, roundName, slotOf, THIRD } from './tournament/rounds'
import './tournament/Tournament.css'

const WATCHING = 5_000
/** A result can still be taken back. */
const FINISHED = 30_000

/** From one season to another everything starts anew. */
export function TournamentScreen() {
  const { id } = useParams<{ id: string }>()
  return <TournamentView key={id} id={id!} />
}

function TournamentView({ id }: { id: string }) {
  const { t } = useTranslation()
  const me = useMe()
  const layout = useLayout()
  const navigate = useNavigate()
  const queries = useQueryClient()
  const toast = useToast()
  const { state } = useSession()
  const offline = state.status === 'ready' && state.offline
  const players = usePlayers()

  const key = ['tournaments', me.id, id]
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.tournament(id, signal),
    enabled: !offline,
    staleTime: 0,
    // Others play at the same time.
    refetchInterval: (q) => (q.state.data ? (q.state.data.finished ? FINISHED : WATCHING) : false),
  })
  // A match that only this device knows about so far.
  const local = useQuery({ queryKey: ['local-matches'], queryFn: loadAllLocal, networkMode: 'always' })
  const gone = query.error instanceof ApiError && [403, 404].includes(query.error.status)
  const tournament = gone ? undefined : query.data

  const [selected, setSelected] = useState<Pick<Fixture, 'id' | 'entrants'> | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [all, setAll] = useState(false)
  const fixture = tournament?.rounds.flat().find((f) => f.id === selected?.id)
  // Somebody else has started or decided it in the meantime.
  const others = fixture !== undefined && fixture.entrants.join() !== selected?.entrants.join()
  const stale = others || (fixture !== undefined && !isReady(fixture) && !fixture.walkover)
  useEffect(() => {
    if (!stale) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the dialog has nothing left to offer
    setSelected(null)
    if (others) toast.show(t('tournament.changed'))
  }, [stale, others, toast, t])

  const back = '/tournaments'
  if (!tournament) {
    return (
      <div className="page">
        <PageHeader title={t('tournament.title')} back={back} />
        {offline ? (
          <OfflineBanner message={t('tournament.needsConnection')} />
        ) : query.isError ? (
          <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingState />
        )}
      </div>
    )
  }

  const attempt = async (act: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await act()
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const start = (f: Fixture, starter: 0 | 1, remote: boolean) => attempt(async () => {
    const sides = [starter, 1 - starter].map((side) => {
      const entrant = tournament.entrants[f.entrants[side]!]
      return {
        name: entrant.name,
        players: entrant.members.map(({ playerId, name }): Player =>
          players.data?.find((p) => p.id === playerId)
          ?? { id: playerId, name, type: 'guest', userId: null, isMe: playerId === me.playerId, canManage: false, archived: false }),
      }
    })
    const match = await startMatch({ me, config: tournament.config, context: 'match', sides, tournament: { id: tournament.id, fixture: f.id }, remote })
    navigate(`/match/${match}`)
  })

  const decide = (f: Fixture, winner: 0 | 1 | null) => attempt(async () => {
    await queries.cancelQueries({ queryKey: key })
    queries.setQueryData(key, await api.setWalkover(tournament.id, f.id, { winner, entrants: f.entrants }))
    setSelected(null)
  })

  const remove = () => attempt(async () => {
    await api.deleteTournament(tournament.id)
    navigate(back, { replace: true })
    queries.removeQueries({ queryKey: key })
    void queries.invalidateQueries({ queryKey: ['tournaments', me.id], exact: true })
  })

  // Whoever played in another season of the league only watches this one.
  const mayPlay = tournament.canManage || tournament.entrants.some((e) => e.members.some((m) => m.playerId === me.playerId))

  const unsent = (f: Fixture) => local.data?.find((m) =>
    m.create && m.meta.status !== 'aborted' && m.meta.tournament?.id === tournament.id && m.meta.tournament.fixture === f.id
    && isMatchOf(tournament, f, m.meta.sides))

  /** What a tap leads to, if anything. */
  const action = (f: Fixture): (() => void) | undefined => {
    const mine = isReady(f) ? unsent(f) : undefined
    if (mine) return () => navigate(`/match/${mine.id}`)
    const { match } = f
    if (match) return match.id === null ? undefined : () => navigate(match.status === 'live' ? `/match/${match.id}` : `/history?match=${match.id}`)
    // A season that another one has followed is over, played or not.
    if (tournament.finished && !(tournament.latest || tournament.season === null)) return undefined
    return (isReady(f) && mayPlay) || (f.walkover && tournament.canManage) ? () => setSelected(f) : undefined
  }
  const box = (f: Fixture) => <FixtureBox tournament={tournament} fixture={f} onSelect={action(f)} />

  const open = tournament.finished ? 0 : openFixtures(tournament)
  return (
    <div className="page">
      <PageHeader
        title={tournament.name}
        back={back}
        sub={[t(`tournament.${tournament.kind}`), ...(tournament.season === null ? [] : [t('tournament.season', { season: tournament.season })]), formatConfigSummary(tournament.config), ...(open > 0 ? [t('tournament.open', { count: open })] : [])].join(', ')}
      >
        {tournament.canManage && tournament.latest && !offline ? (
          <Button variant={tournament.finished ? 'primary' : 'secondary'} onClick={() => navigate(`/tournaments/new?previous=${tournament.id}`)}>
            {t('tournament.nextSeason')}
          </Button>
        ) : null}
      </PageHeader>
      {offline ? <OfflineBanner message={t('tournament.needsConnection')} /> : null}
        {tournament.finished ? (
          <p className="tournament-winner" role="status">
            <IconTrophy size={24} />
            {tournament.winner === null ? t(tournament.season === null ? 'tournament.shared' : 'tournament.noWinner') : t(tournament.season === null ? 'tournament.won' : 'tournament.wonSeason', { name: entrantName(tournament, tournament.winner) })}
          </p>
        ) : null}

      {tournament.season !== null && (tournament.season > 1 || !tournament.latest) ? (
        <div>
          <SegmentedControl
            full={layout === 'phone'}
            ariaLabel={t('tournament.seasons')}
            value={all ? 'all' : 'one'}
            onChange={(value) => setAll(value === 'all')}
            options={[
              { value: 'one', label: t('tournament.season', { season: tournament.season }) },
              { value: 'all', label: t('tournament.allSeasons') },
            ]}
          />
        </div>
      ) : null}

      {all ? (
        <Seasons id={tournament.id} />
      ) : tournament.kind === 'league' ? (
        <League tournament={tournament} box={box} />
      ) : layout === 'phone' ? (
        <Rounds tournament={tournament} box={box} />
      ) : (
        <Bracket tournament={tournament} box={box} />
      )}

      {tournament.canManage && !offline ? (
        <Block className="block-rows">
          <button type="button" className="menu-row menu-row-danger" onClick={() => setDeleting(true)}>
            {t(tournament.season === null ? 'tournament.delete' : 'tournament.deleteSeason')}
          </button>
        </Block>
      ) : null}

      {fixture && !stale ? (
        <FixtureDialog
          key={fixture.id}
          tournament={tournament}
          fixture={fixture}
          offline={offline}
          busy={busy}
          canBeRemote={fixture.entrants.every((e) => e !== null && tournament.entrants[e].members.some((m) => players.data?.find((p) => p.id === m.playerId)?.type === 'user'))}
          onStart={(starter, remote) => void start(fixture, starter, remote)}
          onWalkover={(winner) => void decide(fixture, winner)}
          onClose={() => setSelected(null)}
        />
      ) : null}
      <Modal
        open={deleting}
        title={t(tournament.season === null ? 'tournament.delete' : 'tournament.deleteSeason')}
        onClose={() => setDeleting(false)}
        footer={
          <>
            <Button onClick={() => setDeleting(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" disabled={busy} onClick={() => void remove()}>{t('common.delete')}</Button>
          </>
        }
      >
        <p>{t('tournament.deleteDesc')}</p>
      </Modal>
    </div>
  )
}

type Box = (fixture: Fixture) => React.ReactNode

/** One round at a time, the one that is being played first. */
function Rounds({ tournament, box }: { tournament: Tournament; box: Box }) {
  const { t } = useTranslation()
  const current = tournament.rounds.findIndex((round) => round.some((f) => f.winner === null))
  const [chosen, setChosen] = useState<number | null>(null)
  const shown = chosen ?? (current < 0 ? tournament.rounds.length - 1 : current)
  return (
    <div className="stack">
      {tournament.rounds.length > 1 ? (
        <SegmentedControl
          scroll
          ariaLabel={t('tournament.rounds')}
          value={String(shown)}
          onChange={(value) => setChosen(Number(value))}
          options={tournament.rounds.map((_, i) => ({ value: String(i), label: roundName(tournament, i) }))}
        />
      ) : null}
      {[...tournament.rounds[shown]].sort((a, b) => Number(a.id === THIRD) - Number(b.id === THIRD)).map((f) => (
        <div key={f.id}>
          {f.id === THIRD ? <h3 className="fixture-title">{t('tournament.third')}</h3> : null}
          {box(f)}
        </div>
      ))}
    </div>
  )
}

/** All rounds next to each other, each fixture between the two it follows. */
function Bracket({ tournament, box }: { tournament: Tournament; box: Box }) {
  const { t } = useTranslation()
  const third = tournament.rounds.at(-1)!.find((f) => f.id === THIRD)
  const followed = new Set(tournament.rounds.flat().flatMap((f) => f.from.flatMap((s) => (s && 'winnerOf' in s ? [s.winnerOf] : []))))
  return (
    <>
      <Section title={t('tournament.bracket')} topic="games">
      <div className="bracket" role="region" aria-label={t('tournament.bracket')} tabIndex={0} style={{ '--rounds': tournament.rounds.length } as React.CSSProperties}>
        {tournament.rounds.map((round, i) => (
          <section key={i} className="bracket-round">
            <h2 className="bracket-title">{roundName(tournament, i)}</h2>
            <div className="bracket-slots" style={{ gridTemplateRows: `repeat(${2 ** (tournament.rounds.length - 1)}, 1fr)` }}>
              {round.filter((f) => f.id !== THIRD).map((f) => {
                const { row, span } = slotOf(f.id)
                return (
                  <div
                    key={f.id}
                    className={`bracket-slot ${followed.has(f.id) ? (((row - 1) / span) % 2 === 0 ? 'bracket-down' : 'bracket-up') : ''} ${f.from.some(Boolean) ? 'bracket-follows' : ''}`}
                    style={{ gridRow: `${row} / span ${span}` }}
                  >
                    {box(f)}
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      </Section>
      {third ? (
        <Section title={t('tournament.third')} topic="games" className="bracket-third">
          {box(third)}
        </Section>
      ) : null}
    </>
  )
}

function League({ tournament, box }: { tournament: Tournament; box: Box }) {
  const { t } = useTranslation()
  const rounds = tournament.rounds.map((fixtures, i) => ({ fixtures, name: roundName(tournament, i) }))
  const done = (round: (typeof rounds)[number]) => round.fixtures.every((f) => f.winner !== null)
  const list = (part: typeof rounds) => part.map((round) => (
    <div key={round.name} className="stack">
      <h3 className="fixture-title">{round.name}</h3>
      {round.fixtures.map((f) => <div key={f.id}>{box(f)}</div>)}
    </div>
  ))
  const open = rounds.filter((r) => !done(r))
  const played = rounds.filter(done)
  return (
    <div className="league">
      <Section title={t('tournament.table')} topic="games" hint={t('tournament.tableHint')}>
        <Standings label={t('tournament.table')} rows={tournament.standings!.map((row) => ({ ...row, name: entrantName(tournament, row.entrant) }))} />
      </Section>
      <div className="league-lists">
        {open.length > 0 ? <Section title={t(tournament.finished ? 'tournament.notPlayed' : 'tournament.next')} topic="games"><div className="league-rounds">{list(open)}</div></Section> : null}
        {played.length > 0 ? <Section title={t('tournament.done')} topic="games"><div className="league-rounds">{list(played)}</div></Section> : null}
      </div>
    </div>
  )
}

function Standings({ label, rows }: { label: string; rows: (Omit<Standing, 'entrant'> & { name: string; titles?: number })[] }) {
  const { t } = useTranslation()
  const titles = rows[0]?.titles !== undefined
  return (
    <>
      <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th><span className="sr-only">{t('tournament.place')}</span></th>
              <th>{t('tournament.entrant')}</th>
              {titles ? <th className="num">{t('tournament.titles')}</th> : null}
              <th className="num">{t('tournament.played')}</th>
              <th className="num">{t('tournament.wins')}</th>
              <th className="num">{t('tournament.legs')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <td className="fig">{formatPlace(row.place)}</td>
                <td className="strong">{row.name}</td>
                {titles ? <td className="num">{fmtInt(row.titles!)}</td> : null}
                <td className="num">{fmtInt(row.played)}</td>
                <td className="num">{fmtInt(row.won)}</td>
                <td className="num">{`${row.legsWon}:${row.legsLost}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** The league as a whole: who has done best over all seasons, and the way to each of them. */
function Seasons({ id }: { id: string }) {
  const { t } = useTranslation()
  const me = useMe()
  const navigate = useNavigate()
  const query = useQuery({
    queryKey: ['tournaments', me.id, id, 'seasons'],
    queryFn: ({ signal }) => api.seasons(id, signal),
    staleTime: 0,
    // Late results count for their season.
    refetchInterval: FINISHED,
  })
  if (!query.data) return query.isError ? <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} /> : <LoadingState />
  return (
    <div className="league">
      <Section title={t('tournament.total')} topic="games" hint={t('tournament.tableHint')}>
        <Standings label={t('tournament.total')} rows={query.data.total.map((row) => ({ ...row, name: sideDisplayName(row) }))} />
      </Section>
      <Section title={t('tournament.seasons')} topic="games">
        <div className="list">
          {query.data.seasons.map((season) => (
            <TournamentRow key={season.id} tournament={season} onClick={() => navigate(`/tournaments/${season.id}`)} />
          ))}
        </div>
      </Section>
    </div>
  )
}

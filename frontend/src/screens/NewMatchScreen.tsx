import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import type { GhostKind, GhostLeg, LastMatch, Player } from '../api/types'
import { useGhosts } from '../app/ghosts'
import { useLastSetup } from '../app/lastSetup'
import { useCreateGuest, usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { EngineError, validateSetup } from '../engine'
import { BOT_AVERAGES, BOT_LEVELS, botLevel, botPlayer, GHOST_ID, ghostPlayer, knownBot } from '../match/bots'
import { canHaveGhost, chosenGhost, ghostOf, ghostRules } from '../match/ghost'
import { drawn, startMatch } from '../match/startMatch'
import { errorText, fmtInt } from '../ui/format'
import { programKey } from '../ui/modes'
import { IconArrowUp, IconClose, IconPlus, IconQr, IconShuffle } from '../ui/icons'
import { PageHeader } from '../ui/PageHeader'
import {
  Block,
  Button,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  OfflineBanner,
  Section,
  Stepper,
  TextInput,
  Toggle,
} from '../ui/primitives'
import { shuffled } from '../ui/shuffled'
import { useToast } from '../ui/Toast'
import { InviteDialog } from './codes/InviteDialog'
import { useLobby } from './codes/useLobby'
import { GameFields } from './setup/GameFields'
import { GhostFields } from './setup/GhostFields'
import { soloWith, teamsWith, type TeamDraft } from './setup/lineup'
import { useGameSetup } from './setup/useGameSetup'

/** Somewhat below the average of a pub player, so that the first match is not lost at once. */
const FIRST_BOT = 4

/** Begins with what was played last. That is looked up first, because nothing may change below the finger later. */
export function NewMatchScreen() {
  const { t } = useTranslation()
  const last = useLastSetup()
  const [saved, setSaved] = useState<LastMatch | null>()
  if (saved === undefined && !last.isFetching) setSaved(last.data ?? null)
  if (saved !== undefined) return <MatchSetup saved={saved} />
  return (
    <div className="page setup-page">
      <PageHeader title={t('newMatch.title')} back="/" />
      <LoadingState />
    </div>
  )
}

function MatchSetup({ saved }: { saved: LastMatch | null }) {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const navigate = useNavigate()
  const toast = useToast()
  const playersQuery = usePlayers()
  const createGuest = useCreateGuest()
  const offline = state.status === 'ready' && state.offline

  const savedTeams = saved?.sides.some((s) => s.playerIds.length > 1 || s.name !== null) ?? false
  const [teamsEnabled, setTeamsEnabled] = useState<boolean>(savedTeams)
  const [soloIds, setSoloIds] = useState<string[]>(() => {
    if (saved && !savedTeams && saved.sides.length > 0) {
      return saved.sides.flatMap((s) => s.playerIds)
    }
    return [me.playerId]
  })
  const [teamDrafts, setTeamDrafts] = useState<TeamDraft[]>(() => {
    if (saved && savedTeams && saved.sides.length >= 2) {
      return saved.sides.map((s) => ({ name: s.name ?? '', playerIds: [...s.playerIds] }))
    }
    return [
      { name: '', playerIds: [me.playerId] },
      { name: '', playerIds: [] },
    ]
  })
  const [activeTeamIdx, setActiveTeamIdx] = useState(0)

  const [guestName, setGuestName] = useState('')
  const [addingGuest, setAddingGuest] = useState(false)
  const [starting, setStarting] = useState(false)
  const [remoteWanted, setRemoteWanted] = useState(saved?.remote ?? false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const players = useMemo(() => (playersQuery.data ?? []).filter((p) => !p.archived), [playersQuery.data])
  const playerMap = useMemo(
    () => new Map<string, Player>([...players, ...BOT_AVERAGES.map((_, i) => botPlayer(i + 1)), ghostPlayer].map((p) => [p.id, p])),
    [players],
  )

  // Keep only existing non-archived players
  const validSoloIds = useMemo(
    () => (playersQuery.data ? soloIds.filter((id) => playerMap.has(id)) : soloIds),
    [soloIds, playerMap, playersQuery.data],
  )
  const validTeams = useMemo(
    () =>
      playersQuery.data
        ? teamDrafts.map((td) => ({ ...td, playerIds: td.playerIds.filter((id) => playerMap.has(id)) }))
        : teamDrafts,
    [teamDrafts, playerMap, playersQuery.data],
  )

  const activeTeam = Math.min(activeTeamIdx, validTeams.length - 1)

  const selectedSet = useMemo(() => {
    if (!teamsEnabled) return new Set(validSoloIds)
    return new Set(validTeams.flatMap((td) => td.playerIds))
  }, [teamsEnabled, validSoloIds, validTeams])

  // Takes two people who can sign in, and a connection.
  const canBeRemote = !offline && [...selectedSet].filter((id) => playerMap.get(id)?.type === 'user').length > 1
  const remote = canBeRemote && remoteWanted
  const remoteMissing = canBeRemote ? null : offline ? 'newMatch.remoteOffline' as const : 'newMatch.remoteNeeds' as const

  const chosenBot = [...selectedSet].find((id) => botLevel(id) !== null)
  const [lastLevel, setLastLevel] = useState(() => botLevel(chosenBot ?? '') ?? FIRST_BOT)
  const level = botLevel(chosenBot ?? '') ?? lastLevel

  const sideCount = teamsEnabled ? validTeams.length : validSoloIds.length

  const { game, config, change } = useGameSetup(saved?.config, sideCount)

  // Asked for in any case, so that the legs are here when there is no connection later.
  const ghostsQuery = useGhosts()
  const [ghostKind, setGhostKind] = useState<GhostKind>(saved?.ghost?.kind ?? 'random')
  /** Chosen by hand, which goes for the rules they were played under. */
  const [chosenLegs, setChosenLegs] = useState<{ rules: string; legs: GhostLeg[] } | null>(() =>
    saved?.ghost?.kind === 'chosen' ? { rules: programKey(saved.config), legs: saved.ghost.legs } : null,
  )
  const withGhost = !teamsEnabled && selectedSet.has(GHOST_ID)
  const ownGhosts = ghostRules(ghostsQuery.data, config)
  const byHand = ghostKind === 'chosen' && ownGhosts && chosenLegs?.rules === programKey(config) ? chosenGhost(chosenLegs.legs) : null
  const ghost = withGhost ? (byHand ?? ghostOf(ownGhosts, ghostKind)) : null
  /** Why there is no ghost to add. Without an answer it can be added, and says itself what is missing. */
  const ghostMissing = ghostsQuery.isError || ownGhosts ? null : ghostsQuery.data?.length === 0 ? t('ghost.noneYet') : ghostsQuery.data ? t('ghost.noneHere') : t('ghost.yourself')

  const validationError = useMemo<string | null>(() => {
    if (remoteWanted && remoteMissing) return t(remoteMissing)
    if (teamsEnabled) {
      if (validTeams.length < 2) return t('newMatch.equalTeamsHint')
      const firstLen = validTeams[0].playerIds.length
      if (firstLen < 1 || validTeams.some((td) => td.playerIds.length !== firstLen)) {
        return t('newMatch.equalTeamsHint')
      }
    } else if (validSoloIds.every((id) => knownBot(id))) {
      return t('newMatch.noPlayersSelected')
    }
    const sides = teamsEnabled
      ? validTeams.map((td) => ({ members: td.playerIds }))
      : validSoloIds.map((id) => ({ members: [id] }))
    try {
      validateSetup(drawn(config, sides.length), sides)
      return null
    } catch (err) {
      if (err instanceof EngineError) return errorText(err)
      return t('errors.invalid_config')
    }
  }, [teamsEnabled, validTeams, validSoloIds, config, remoteWanted, remoteMissing, t])

  const addPlayer = (id: string) => {
    if (selectedSet.has(id)) return
    if (teamsEnabled) {
      const next = validTeams.map((td, idx) => (idx === activeTeam ? { ...td, playerIds: [...td.playerIds, id] } : td))
      setTeamDrafts(next)
      // On to the team that still lacks somebody, so that filling them is one tap for each player.
      const sizes = next.map((td) => td.playerIds.length)
      if (Math.min(...sizes) < sizes[activeTeam]) setActiveTeamIdx(sizes.indexOf(Math.min(...sizes)))
    } else {
      setSoloIds((prev) => [...prev, id])
    }
  }

  // A new guest arrives later, when the line-up may already look different.
  const addLatest = useRef(addPlayer)
  useEffect(() => {
    addLatest.current = addPlayer
  })

  const removePlayer = (id: string) => {
    if (teamsEnabled) {
      setTeamDrafts((prev) => prev.map((td) => ({ ...td, playerIds: td.playerIds.filter((p) => p !== id) })))
    } else {
      setSoloIds((prev) => prev.filter((p) => p !== id))
    }
  }

  const [inviteOpen, setInviteOpen] = useState(false)
  // Into both line-ups, so that switching to teams and back neither loses nor revives anybody.
  const lobby = useLobby((change) => {
    // Somebody whose account is newer than the list on this screen.
    if (change.joined.some((id) => !playerMap.has(id))) void playersQuery.refetch()
    setSoloIds((prev) => soloWith(prev, change))
    setTeamDrafts((prev) => teamsWith(prev, change))
  })

  /** Another strength is another player, in the same place. */
  const changeLevel = (direction: -1 | 1) => {
    const next = level + direction
    setLastLevel(next)
    const swap = (ids: string[]) => ids.map((id) => (botLevel(id) === null ? id : botPlayer(next).id))
    if (teamsEnabled) setTeamDrafts((prev) => prev.map((td) => ({ ...td, playerIds: swap(td.playerIds) })))
    else setSoloIds(swap)
  }

  const moveUp = (idx: number) => {
    const next = [...validSoloIds]
    ;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
    setSoloIds(next)
  }

  const setStarterSide = (idx: number) => {
    if (idx === 0) return
    if (teamsEnabled) {
      setTeamDrafts((prev) => [prev[idx], ...prev.filter((_, i) => i !== idx)])
      setActiveTeamIdx(0)
    } else {
      setSoloIds([validSoloIds[idx], ...validSoloIds.filter((_, i) => i !== idx)])
    }
  }

  const randomizeOrder = () => {
    if (teamsEnabled) {
      setTeamDrafts((prev) => shuffled(prev.map((td) => ({ ...td, playerIds: shuffled(td.playerIds) }))))
    } else {
      setSoloIds(shuffled)
    }
  }

  const handleAddGuest = async (e: FormEvent) => {
    e.preventDefault()
    const clean = guestName.trim()
    if (!clean) return
    setAddingGuest(true)
    try {
      const created = await createGuest(clean)
      setGuestName('')
      addLatest.current(created.id)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setAddingGuest(false)
    }
  }

  const handleStart = async () => {
    if (validationError) return
    if (withGhost && !ghost) return
    setStarting(true)
    setSubmitError(null)
    try {
      if (!(await lobby.settled())) {
        setSubmitError(t('codes.changed'))
        return
      }
      const sides = teamsEnabled
        ? validTeams.map((td) => ({
            name: td.name.trim() || null,
            players: td.playerIds.map((id) => playerMap.get(id)!).filter(Boolean),
          }))
        : validSoloIds.map((id) => ({
            name: null,
            players: [playerMap.get(id)!].filter(Boolean),
          }))

      const id = await startMatch({ me, config, context: 'match', sides, ghost, lobby: lobby.code, remote })
      lobby.forget()
      navigate(`/match/${id}`)
    } catch (err) {
      setSubmitError(errorText(err))
    } finally {
      setStarting(false)
    }
  }

  const free = players.filter((p) => !selectedSet.has(p.id))
  const teamName = (idx: number) => validTeams[idx].name.trim() || t('newMatch.teamName', { index: idx + 1 })

  return (
    <div className="page setup-page">
      <PageHeader title={t('newMatch.title')} back="/" />

      {offline ? <OfflineBanner /> : null}

      <div className="setup">
        <Section title={t('newMatch.game')}>
          <GameFields game={game} onChange={change} sideCount={sideCount} />
        </Section>

        <div className="setup-side">
          <Section
            title={t('newMatch.participants')}
            aside={
              selectedSet.size > 1 ? (
                <Button variant="ghost" size="sm" className="aside-btn" onClick={randomizeOrder}>
                  <IconShuffle size={18} />
                  {t('newMatch.randomOrder')}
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
                  <Toggle
                    id="teams-toggle"
                    label={t('newMatch.teamsEnabled')}
                    checked={teamsEnabled}
                    onChange={(checked) => {
                      setTeamsEnabled(checked)
                      if (checked && teamDrafts.every((td) => td.playerIds.length === 0)) {
                        // In a team nobody knows what the ghost would throw.
                        const ids = validSoloIds.filter((id) => id !== GHOST_ID)
                        setTeamDrafts([
                          { name: '', playerIds: ids.slice(0, 1) },
                          { name: '', playerIds: ids.slice(1, 2) },
                        ])
                        setActiveTeamIdx(0)
                      }
                    }}
                  />
                  {/* Always there, so that it is found before somebody to play with has been chosen. */}
                  <Toggle
                    id="remote-toggle"
                    label={t('newMatch.remote')}
                    hint={t(remoteWanted ? (remoteMissing ?? 'newMatch.remoteOn') : 'newMatch.remoteHint')}
                    checked={remoteWanted}
                    onChange={setRemoteWanted}
                  />
                  {teamsEnabled ? (
                    <Stepper
                      label={t('newMatch.sideCount')}
                      value={validTeams.length}
                      min={2}
                      max={4}
                      onStep={(direction) => {
                        if (direction > 0) {
                          setTeamDrafts((prev) => [...prev, { name: '', playerIds: [] }])
                          setActiveTeamIdx(validTeams.length)
                        } else {
                          setTeamDrafts((prev) => prev.slice(0, -1))
                          setActiveTeamIdx((i) => Math.min(i, validTeams.length - 2))
                        }
                      }}
                    />
                  ) : (
                    validSoloIds.map((id, idx) => (
                      <div key={id} className="lineup-row">
                        <span className="grow">
                          <span className="lineup-name truncate">{playerMap.get(id)?.name}</span>
                          {idx === 0 ? <span className="small muted">{t('newMatch.starter')}</span> : null}
                        </span>
                        {idx > 1 ? (
                          <Button variant="ghost" size="sm" onClick={() => setStarterSide(idx)}>
                            {t('newMatch.setStarter')}
                          </Button>
                        ) : null}
                        {idx > 0 ? (
                          <Button
                            variant="ghost"
                            iconOnly
                            aria-label={t('newMatch.moveUp', { name: playerMap.get(id)?.name })}
                            onClick={() => moveUp(idx)}
                          >
                            <IconArrowUp size={20} />
                          </Button>
                        ) : null}
                        <Button
                          variant="ghost"
                          iconOnly
                          aria-label={t('newMatch.remove', { name: playerMap.get(id)?.name })}
                          onClick={() => removePlayer(id)}
                        >
                          <IconClose size={20} />
                        </Button>
                      </div>
                    ))
                  )}
                </Block>

                {teamsEnabled
                  ? validTeams.map((team, idx) => (
                      <Block key={idx} className={`team ${activeTeam === idx ? 'team-active' : ''}`}>
                        <div className="row">
                          <TextInput
                            aria-label={t('newMatch.teamNamePlaceholder')}
                            placeholder={t('newMatch.teamName', { index: idx + 1 })}
                            maxLength={100}
                            value={team.name}
                            onFocus={() => setActiveTeamIdx(idx)}
                            onChange={(e) => {
                              const name = e.target.value
                              setTeamDrafts((prev) => prev.map((td, i) => (i === idx ? { ...td, name } : td)))
                            }}
                          />
                          {idx === 0 ? (
                            <span className="small muted team-first">{t('newMatch.starter')}</span>
                          ) : (
                            <Button variant="ghost" size="sm" onClick={() => setStarterSide(idx)}>
                              {t('newMatch.setStarter')}
                            </Button>
                          )}
                        </div>
                        <div className="chips">
                          {team.playerIds.map((pid) => (
                            <button key={pid} type="button" className="chip" onClick={() => removePlayer(pid)}>
                              <span>{playerMap.get(pid)?.name}</span>
                              <IconClose size={16} />
                            </button>
                          ))}
                          {activeTeam !== idx ? (
                            <button type="button" className="chip chip-plain" onClick={() => setActiveTeamIdx(idx)}>
                              <IconPlus size={16} />
                              {t('newMatch.addPlayer')}
                            </button>
                          ) : null}
                        </div>
                      </Block>
                    ))
                  : null}

                {chosenBot ? (
                  <Block>
                    <Stepper label={t('bot.strength')} value={level} min={1} max={BOT_LEVELS} onStep={changeLevel} />
                    <p className="small muted">{t('bot.hint', { average: fmtInt(BOT_AVERAGES[level - 1]) })}</p>
                  </Block>
                ) : null}

                {withGhost ? (
                  <GhostFields
                    config={config}
                    rules={ownGhosts}
                    ghost={ghost}
                    query={ghostsQuery}
                    onChange={setGhostKind}
                    onChoose={(legs) => {
                      setChosenLegs({ rules: programKey(config), legs })
                      setGhostKind('chosen')
                    }}
                  />
                ) : null}

                <Field label={teamsEnabled ? t('newMatch.addToTeam', { team: teamName(activeTeam) }) : t('newMatch.addPlayer')}>
                  <div className="player-pool">
                    {chosenBot ? null : (
                      <button type="button" className="chip" onClick={() => addPlayer(botPlayer(level).id)}>
                        <span className="chip-who">
                          <span className="grow truncate">Dart Bot</span>
                          <span className="small muted">{t('bot.computer')}</span>
                        </span>
                        <IconPlus size={16} />
                      </button>
                    )}
                    {withGhost || teamsEnabled || !canHaveGhost(config) ? null : (
                      <button type="button" className="chip" disabled={ghostMissing !== null} onClick={() => addPlayer(GHOST_ID)}>
                        <span className="chip-who">
                          <span className="grow truncate">{ghostPlayer.name}</span>
                          <span className="small muted">{ghostMissing ?? t('ghost.yourself')}</span>
                        </span>
                        <IconPlus size={16} />
                      </button>
                    )}
                    {free.map((p) => (
                      <button key={p.id} type="button" className="chip" onClick={() => addPlayer(p.id)}>
                        <span className="grow truncate">{p.name}</span>
                        {p.type === 'guest' ? <span className="small muted">{t('common.guest')}</span> : null}
                        <IconPlus size={16} />
                      </button>
                    ))}
                  </div>
                </Field>

                {/* Also works offline. */}
                <form className="row" onSubmit={handleAddGuest}>
                  <TextInput
                    aria-label={t('newMatch.guestNamePlaceholder')}
                    placeholder={t('newMatch.guestNamePlaceholder')}
                    maxLength={100}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    disabled={addingGuest}
                  />
                  <Button type="submit" disabled={addingGuest || !guestName.trim()}>
                    {t('newMatch.addGuest')}
                  </Button>
                </form>

                {offline ? null : (
                  <Button
                    onClick={() => {
                      lobby.open()
                      setInviteOpen(true)
                    }}
                  >
                    <IconQr size={20} />
                    {t('codes.invite')}
                  </Button>
                )}
              </div>
            )}
          </Section>

          <div className="setup-start">
            {submitError ? (
              <Notice tone="danger" role="alert">
                <span>{submitError}</span>
              </Notice>
            ) : validationError && !playersQuery.isLoading ? (
              <p className="small muted" role="status">
                {validationError}
              </p>
            ) : null}
            <Button
              variant="primary"
              size="lg"
              full
              disabled={Boolean(validationError) || (withGhost && !ghost) || starting || addingGuest || playersQuery.isLoading}
              onClick={handleStart}
            >
              {starting ? t('newMatch.starting') : t('newMatch.start')}
            </Button>
          </div>
        </div>
      </div>

      <InviteDialog open={inviteOpen} lobby={lobby.lobby} ended={lobby.ended} error={lobby.error} onRetry={lobby.open} onClose={() => setInviteOpen(false)} />
    </div>
  )
}

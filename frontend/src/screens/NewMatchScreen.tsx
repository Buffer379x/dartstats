import { useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import type { Player } from '../api/types'
import { useCreateGuest, usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import {
  EngineError,
  validateSetup,
  type CricketVariant,
  type GameConfig,
  type SegmentRule,
} from '../engine'
import { startMatch } from '../match/startMatch'
import { errorText } from '../ui/format'
import { IconArrowDown, IconArrowUp, IconClose, IconPlus, IconShuffle } from '../ui/icons'
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  LoadingState,
  OfflineBanner,
  SegmentedControl,
  TextInput,
  Toggle,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { loadLastSetup, saveLastSetup } from './setupStorage'
import './NewMatch.css'

type ModeChoice = '301' | '501' | '701' | '901' | 'custom' | 'cricket'

interface TeamDraft {
  name: string
  playerIds: string[]
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function initialMode(cfg: GameConfig | undefined): ModeChoice {
  if (!cfg) return '501'
  if (cfg.mode === 'cricket') return 'cricket'
  if (cfg.start === 301 || cfg.start === 501 || cfg.start === 701 || cfg.start === 901) {
    return String(cfg.start) as ModeChoice
  }
  return 'custom'
}

export function NewMatchScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const navigate = useNavigate()
  const toast = useToast()
  const playersQuery = usePlayers()
  const createGuest = useCreateGuest()
  const offline = state.status === 'ready' && state.offline

  const saved = useMemo(() => loadLastSetup(), [])

  const [mode, setMode] = useState<ModeChoice>(() => initialMode(saved?.config))
  const [customStart, setCustomStart] = useState<string>(() =>
    saved?.config.mode === 'x01' ? String(saved.config.start) : '501',
  )
  const [inRule, setInRule] = useState<SegmentRule>(() =>
    saved?.config.mode === 'x01' ? saved.config.in : 'straight',
  )
  const [outRule, setOutRule] = useState<SegmentRule>(() =>
    saved?.config.mode === 'x01' ? saved.config.out : 'double',
  )
  const [cricketVariant, setCricketVariant] = useState<CricketVariant>(() =>
    saved?.config.mode === 'cricket' ? saved.config.variant : 'standard',
  )
  const [formatType, setFormatType] = useState<'first_to' | 'best_of'>(() =>
    saved?.config.format.type ?? 'first_to',
  )
  const [legs, setLegs] = useState<number>(() => saved?.config.format.legs ?? 3)
  const [sets, setSets] = useState<number>(() => saved?.config.format.sets ?? 1)

  const [teamsEnabled, setTeamsEnabled] = useState<boolean>(() => saved?.teams ?? false)
  const [soloIds, setSoloIds] = useState<string[]>(() => {
    if (saved && !saved.teams && saved.sides.length > 0) {
      return saved.sides.flatMap((s) => s.playerIds)
    }
    return [me.playerId]
  })
  const [teamDrafts, setTeamDrafts] = useState<TeamDraft[]>(() => {
    if (saved?.teams && saved.sides.length >= 2) {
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
  const [submitError, setSubmitError] = useState<string | null>(null)

  const players = useMemo(() => (playersQuery.data ?? []).filter((p) => !p.archived), [playersQuery.data])
  const playerMap = useMemo(() => new Map<string, Player>(players.map((p) => [p.id, p])), [players])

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

  const selectedSet = useMemo(() => {
    if (!teamsEnabled) return new Set(validSoloIds)
    return new Set(validTeams.flatMap((td) => td.playerIds))
  }, [teamsEnabled, validSoloIds, validTeams])

  const sideCount = teamsEnabled ? validTeams.length : validSoloIds.length
  const bestOfAllowed = sideCount <= 2

  const effectiveFormatType = bestOfAllowed ? formatType : 'first_to'

  const config = useMemo<GameConfig>(() => {
    const fmt = { type: effectiveFormatType, legs, sets }
    if (mode === 'cricket') {
      return { mode: 'cricket', variant: cricketVariant, format: fmt }
    }
    const startVal = mode === 'custom' ? Number.parseInt(customStart, 10) : Number.parseInt(mode, 10)
    return { mode: 'x01', start: Number.isFinite(startVal) ? startVal : 0, in: inRule, out: outRule, format: fmt }
  }, [mode, customStart, inRule, outRule, cricketVariant, effectiveFormatType, legs, sets])

  const validationError = useMemo<string | null>(() => {
    if (teamsEnabled) {
      if (validTeams.length < 2) return t('newMatch.equalTeamsHint')
      const firstLen = validTeams[0].playerIds.length
      if (firstLen < 1 || validTeams.some((td) => td.playerIds.length !== firstLen)) {
        return t('newMatch.equalTeamsHint')
      }
    } else if (validSoloIds.length < 1) {
      return t('newMatch.noPlayersSelected')
    }
    if (effectiveFormatType === 'best_of' && (legs % 2 === 0 || sets % 2 === 0 || sideCount > 2)) {
      return t('newMatch.bestOfHint')
    }
    const sides = teamsEnabled
      ? validTeams.map((td) => ({ members: td.playerIds }))
      : validSoloIds.map((id) => ({ members: [id] }))
    try {
      validateSetup(config, sides)
      return null
    } catch (err) {
      if (err instanceof EngineError) return errorText(err)
      return t('errors.invalid_config')
    }
  }, [teamsEnabled, validTeams, validSoloIds, effectiveFormatType, legs, sets, sideCount, config, t])

  const addPlayer = (id: string) => {
    if (selectedSet.has(id)) return
    if (teamsEnabled) {
      setTeamDrafts((prev) =>
        prev.map((td, idx) => (idx === activeTeamIdx ? { ...td, playerIds: [...td.playerIds, id] } : td)),
      )
    } else {
      setSoloIds((prev) => [...prev, id])
    }
  }

  const removePlayer = (id: string) => {
    if (teamsEnabled) {
      setTeamDrafts((prev) => prev.map((td) => ({ ...td, playerIds: td.playerIds.filter((p) => p !== id) })))
    } else {
      setSoloIds((prev) => prev.filter((p) => p !== id))
    }
  }

  const moveSolo = (idx: number, dir: -1 | 1) => {
    setSoloIds((prev) => {
      const next = [...prev]
      const target = idx + dir
      if (target < 0 || target >= next.length) return prev
      ;[next[idx], next[target]] = [next[target], next[idx]]
      return next
    })
  }

  const setStarterSide = (idx: number) => {
    if (idx === 0) return
    if (teamsEnabled) {
      setTeamDrafts((prev) => [prev[idx], ...prev.filter((_, i) => i !== idx)])
      setActiveTeamIdx(0)
    } else {
      setSoloIds((prev) => [prev[idx], ...prev.filter((_, i) => i !== idx)])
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
      addPlayer(created.id)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setAddingGuest(false)
    }
  }

  const handleStart = async () => {
    if (validationError) return
    setStarting(true)
    setSubmitError(null)
    try {
      const sides = teamsEnabled
        ? validTeams.map((td) => ({
            name: td.name.trim() || null,
            players: td.playerIds.map((id) => playerMap.get(id)!).filter(Boolean),
          }))
        : validSoloIds.map((id) => ({
            name: null,
            players: [playerMap.get(id)!].filter(Boolean),
          }))

      saveLastSetup({
        config,
        teams: teamsEnabled,
        sides: sides.map((s) => ({ name: s.name, playerIds: s.players.map((p) => p.id) })),
      })

      const id = await startMatch({ me, config, context: 'match', sides })
      navigate(`/match/${id}`)
    } catch (err) {
      setSubmitError(errorText(err))
    } finally {
      setStarting(false)
    }
  }

  const adjustStep = (current: number, delta: number, oddOnly: boolean) => {
    const step = oddOnly ? 2 : 1
    let next = current + delta * step
    if (oddOnly && next % 2 === 0) next += delta > 0 ? 1 : -1
    return Math.min(99, Math.max(1, next))
  }

  const switchFormatType = (next: 'first_to' | 'best_of') => {
    setFormatType(next)
    if (next === 'best_of') {
      if (legs % 2 === 0) setLegs((v) => Math.min(99, v + 1))
      if (sets % 2 === 0) setSets((v) => Math.min(99, v + 1))
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">{t('newMatch.title')}</h1>
      </div>

      {offline ? <OfflineBanner /> : null}

      <div className="setup-layout">
        {/* Left: Mode & Format */}
        <Card>
          <div className="stack">
            <Field label={t('newMatch.mode')}>
              <div className="mode-chips" role="group" aria-label={t('newMatch.mode')}>
                {(['301', '501', '701', '901', 'custom', 'cricket'] as ModeChoice[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="chip-btn"
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                  >
                    {m === 'custom' ? 'X01' : m === 'cricket' ? 'Cricket' : m}
                  </button>
                ))}
              </div>
            </Field>

            {mode === 'custom' ? (
              <Field label={t('newMatch.customStart')} htmlFor="custom-start">
                <TextInput
                  id="custom-start"
                  type="number"
                  inputMode="numeric"
                  min={2}
                  max={9999}
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                />
              </Field>
            ) : null}

            {mode !== 'cricket' ? (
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
            ) : (
              <Field label={t('newMatch.cricketVariant')}>
                <SegmentedControl
                  full
                  ariaLabel={t('newMatch.cricketVariant')}
                  value={cricketVariant}
                  onChange={setCricketVariant}
                  options={[
                    { value: 'standard', label: t('newMatch.standard') },
                    { value: 'cutthroat', label: t('newMatch.cutthroat') },
                    { value: 'noscore', label: t('newMatch.noscore') },
                  ]}
                />
              </Field>
            )}

            <Field
              label={t('newMatch.format')}
              hint={!bestOfAllowed ? t('newMatch.bestOfHint') : undefined}
            >
              <SegmentedControl
                full
                ariaLabel={t('newMatch.format')}
                value={effectiveFormatType}
                onChange={switchFormatType}
                options={[
                  { value: 'first_to', label: t('newMatch.firstTo') },
                  { value: 'best_of', label: t('newMatch.bestOf'), disabled: !bestOfAllowed },
                ]}
              />
            </Field>

            <div className="grid-2">
              <Field label={t('newMatch.legs')}>
                <div className="stepper">
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`${t('newMatch.legs')} -`}
                    onClick={() => setLegs((v) => adjustStep(v, -1, effectiveFormatType === 'best_of'))}
                    disabled={legs <= 1}
                  >
                    −
                  </Button>
                  <span className="stepper-val">{legs}</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`${t('newMatch.legs')} +`}
                    onClick={() => setLegs((v) => adjustStep(v, 1, effectiveFormatType === 'best_of'))}
                    disabled={legs >= 99}
                  >
                    +
                  </Button>
                </div>
              </Field>

              <Field label={t('newMatch.sets')}>
                <div className="stepper">
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`${t('newMatch.sets')} -`}
                    onClick={() => setSets((v) => adjustStep(v, -1, effectiveFormatType === 'best_of'))}
                    disabled={sets <= 1}
                  >
                    −
                  </Button>
                  <span className="stepper-val">{sets}</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`${t('newMatch.sets')} +`}
                    onClick={() => setSets((v) => adjustStep(v, 1, effectiveFormatType === 'best_of'))}
                    disabled={sets >= 99}
                  >
                    +
                  </Button>
                </div>
              </Field>
            </div>
          </div>
        </Card>

        {/* Right: Players & Teams */}
        <Card>
          <div className="stack">
            <div className="row-between">
              <h2 className="card-title">
                {t('newMatch.participants')}{' '}
                <span className="muted" style={{ fontWeight: 400, fontSize: 'var(--text-sm)' }}>
                  ({selectedSet.size})
                </span>
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={randomizeOrder}
                disabled={selectedSet.size < 2}
              >
                <IconShuffle size={16} />
                {t('newMatch.randomOrder')}
              </Button>
            </div>

            <Toggle
              id="teams-toggle"
              label={t('newMatch.teamsEnabled')}
              checked={teamsEnabled}
              onChange={(checked) => {
                setTeamsEnabled(checked)
                if (checked && teamDrafts.every((td) => td.playerIds.length === 0)) {
                  setTeamDrafts([
                    { name: '', playerIds: validSoloIds.slice(0, 1) },
                    { name: '', playerIds: validSoloIds.slice(1, 2) },
                  ])
                }
              }}
            />

            {playersQuery.isLoading ? (
              <LoadingState />
            ) : playersQuery.isError ? (
              <ErrorState
                message={errorText(playersQuery.error)}
                onRetry={() => void playersQuery.refetch()}
              />
            ) : (
              <>
                {/* Selected lineup */}
                {!teamsEnabled ? (
                  <div className="selected-list">
                    {validSoloIds.length === 0 ? (
                      <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
                        {t('newMatch.noPlayersSelected')}
                      </p>
                    ) : (
                      validSoloIds.map((id, idx) => {
                        const p = playerMap.get(id)
                        if (!p) return null
                        return (
                          <div key={id} className={`selected-item ${idx === 0 ? 'starter' : ''}`}>
                            <div className="row" style={{ minWidth: 0 }}>
                              <span className="tabular muted" style={{ fontSize: 'var(--text-xs)', width: 18 }}>
                                {idx + 1}.
                              </span>
                              <span className="truncate" style={{ fontWeight: 600 }}>
                                {p.name}
                              </span>
                              {idx === 0 ? <Badge tone="primary">{t('newMatch.starter')}</Badge> : null}
                            </div>
                            <div className="row" style={{ gap: 4 }}>
                              {idx > 0 ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setStarterSide(idx)}
                                >
                                  {t('newMatch.setStarter')}
                                </Button>
                              ) : null}
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                aria-label={t('newMatch.moveUp')}
                                disabled={idx === 0}
                                onClick={() => moveSolo(idx, -1)}
                              >
                                <IconArrowUp size={16} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                aria-label={t('newMatch.moveDown')}
                                disabled={idx === validSoloIds.length - 1}
                                onClick={() => moveSolo(idx, 1)}
                              >
                                <IconArrowDown size={16} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                aria-label={t('newMatch.remove')}
                                onClick={() => removePlayer(id)}
                              >
                                <IconClose size={16} />
                              </Button>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                ) : (
                  <div className="stack-sm">
                    <div className="row-between">
                      <span className="field-label">{t('newMatch.sideCount')}</span>
                      <div className="stepper">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={validTeams.length <= 2}
                          onClick={() => {
                            setTeamDrafts((prev) => prev.slice(0, -1))
                            setActiveTeamIdx((i) => Math.min(i, validTeams.length - 2))
                          }}
                        >
                          −
                        </Button>
                        <span className="stepper-val">{validTeams.length}</span>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={validTeams.length >= 4}
                          onClick={() => setTeamDrafts((prev) => [...prev, { name: '', playerIds: [] }])}
                        >
                          +
                        </Button>
                      </div>
                    </div>

                    {validTeams.map((team, tIdx) => (
                      <div
                        key={tIdx}
                        className={`team-box ${tIdx === 0 ? 'starter' : ''}`}
                        onClick={() => setActiveTeamIdx(tIdx)}
                      >
                        <div className="row-between">
                          <div className="row">
                            <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                              {t('newMatch.teamName', { index: tIdx + 1 })}
                            </span>
                            {tIdx === 0 ? <Badge tone="primary">{t('newMatch.starter')}</Badge> : null}
                            {activeTeamIdx === tIdx ? <Badge tone="accent">+</Badge> : null}
                          </div>
                          {tIdx > 0 ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation()
                                setStarterSide(tIdx)
                              }}
                            >
                              {t('newMatch.setStarter')}
                            </Button>
                          ) : null}
                        </div>
                        <TextInput
                          placeholder={t('newMatch.teamNamePlaceholder')}
                          maxLength={100}
                          value={team.name}
                          onChange={(e) => {
                            const val = e.target.value
                            setTeamDrafts((prev) => prev.map((td, i) => (i === tIdx ? { ...td, name: val } : td)))
                          }}
                        />
                        <div className="player-pool">
                          {team.playerIds.map((pid) => {
                            const p = playerMap.get(pid)
                            if (!p) return null
                            return (
                              <button
                                key={pid}
                                type="button"
                                className="player-pill"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  removePlayer(pid)
                                }}
                              >
                                <span>{p.name}</span>
                                <IconClose size={14} />
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Player pool */}
                <Field label={t('newMatch.addPlayer')} hint={t('newMatch.maxPlayersHint')}>
                  <div className="player-pool">
                    {players.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="player-pill"
                        disabled={selectedSet.has(p.id)}
                        onClick={() => addPlayer(p.id)}
                      >
                        <IconPlus size={14} />
                        <span>{p.name}</span>
                        {p.type === 'guest' ? (
                          <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                            {t('common.guest')}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                </Field>

                {/* Inline guest creation (works offline) */}
                <form className="row" onSubmit={handleAddGuest}>
                  <TextInput
                    aria-label={t('newMatch.addGuest')}
                    placeholder={t('newMatch.guestNamePlaceholder')}
                    maxLength={100}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    disabled={addingGuest}
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={addingGuest || !guestName.trim()}
                  >
                    {t('newMatch.addGuest')}
                  </Button>
                </form>
              </>
            )}
          </div>
        </Card>
      </div>

      {validationError ? (
        <div className="notice notice-warning" role="status">
          <span>{validationError}</span>
        </div>
      ) : null}

      {submitError ? (
        <div className="notice notice-danger" role="alert">
          <span>{submitError}</span>
        </div>
      ) : null}

      <div className="setup-submit-bar">
        <Button
          variant="primary"
          size="lg"
          full
          disabled={Boolean(validationError) || starting || playersQuery.isLoading}
          onClick={handleStart}
        >
          {starting ? t('newMatch.starting') : t('newMatch.start')}
        </Button>
      </div>
    </div>
  )
}

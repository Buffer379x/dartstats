import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SegmentRule } from '../../engine'
import { GuideDialog } from '../../ui/Guide'
import { Hint } from '../../ui/Hint'
import type { GuideId } from '../../ui/guides'
import { IconBook, IconChevronRight } from '../../ui/icons'
import { modeName } from '../../ui/modes'
import { Block, Choices, Field, Section, SegmentedControl, SelectInput, Stepper, TextInput, Toggle } from '../../ui/primitives'
import { TargetList } from './TargetList'
import { isLegGame, placesPossible, MATCH_MODES, TRAINING_GAMES, TRAINING_PROGRAMS, type GameSetup, type ModeChoice } from './useGameSetup'
import './Setup.css'

/** What is played and for how long, the same for a match and for training. */
export function GameFields({
  game,
  onChange,
  solo = false,
  sideCount = 1,
  legGames = false,
}: {
  game: GameSetup
  onChange: (part: Partial<GameSetup>) => void
  /** Alone there is nobody to win sets against and no cut-throat. */
  solo?: boolean
  sideCount?: number
  /** Only what is played in legs and always has a winner. */
  legGames?: boolean
}) {
  const { t } = useTranslation()
  const [guideOpen, setGuideOpen] = useState(false)
  const bestOf = sideCount <= 2
  const places = !solo && placesPossible(game.mode, sideCount)
  const odd = game.formatType === 'best_of'
  const rules: { value: SegmentRule; label: string }[] = [
    { value: 'straight', label: t('newMatch.straight') },
    { value: 'double', label: t('newMatch.double') },
    { value: 'master', label: t('newMatch.master') },
  ]
  const variants: { value: GameSetup['variant']; label: string }[] = [
    { value: 'standard', label: t('newMatch.standard') },
    { value: 'cutthroat', label: t('newMatch.cutthroat') },
    { value: 'noscore', label: t('newMatch.noscore') },
  ]
  const stepped = (value: number, direction: -1 | 1) => Math.min(99, Math.max(1, value + direction * (odd ? 2 : 1)))
  const label = (m: ModeChoice) =>
    m === 'custom' ? modeName('x01') : /^\d/.test(m) ? m : modeName(m as Exclude<ModeChoice, '301' | '501' | '701' | '901' | 'custom'>)
  const modes = (list: ModeChoice[]) => list.map((m) => ({ value: m, label: label(m) }))
  const counts = (list: number[]) => list.map((n) => ({ value: String(n), label: String(n) }))
  /** A row with a few values to choose from. */
  const row = <T extends string>(name: string, value: T, onSelect: (value: T) => void, options: { value: T; label: string }[]) => (
    <div className="option-row">
      <span>{name}</span>
      <SegmentedControl ariaLabel={name} value={value} onChange={onSelect} options={options} />
    </div>
  )
  const numberField = (id: string, name: string, value: string, max: number, onInput: (value: string) => void) => (
    <Field label={name} htmlFor={id}>
      <TextInput id={id} type="number" inputMode="numeric" min={2} max={max} value={value} onChange={(e) => onInput(e.target.value)} />
    </Field>
  )
  const legGame = isLegGame(game.mode)
  const guide: GuideId = game.mode === 'checkout' ? game.program : game.mode === 'cricket' || !legGame ? (game.mode as GuideId) : 'x01'
  const guideName = game.mode === 'checkout' ? t(`modes.${game.program}`) : label(game.mode)
  const nextOdd = (value: number) => (value % 2 === 0 ? Math.min(99, value + 1) : value)

  const details = [
    game.mode === 'cricket'
      ? row(
          t('newMatch.cricketVariant'),
          game.variant,
          (variant) => onChange({ variant }),
          solo ? variants.filter((v) => v.value !== 'cutthroat') : variants,
        )
      : null,
    legGame && game.mode !== 'cricket' ? (
      <>
        {row(t('newMatch.inRule'), game.inRule, (inRule) => onChange({ inRule }), rules)}
        {row(t('newMatch.outRule'), game.outRule, (outRule) => onChange({ outRule }), rules)}
      </>
    ) : null,
    game.mode === 'shanghai'
      ? row(t('modes.roundsLabel'), String(game.shanghaiRounds), (n) => onChange({ shanghaiRounds: Number(n) }), counts([7, 10, 20]))
      : null,
    game.mode === 'highscore'
      ? row(t('modes.roundsLabel'), String(game.highscoreRounds), (n) => onChange({ highscoreRounds: Number(n) }), counts([5, 10, 20]))
      : null,
    game.mode === 'clock'
      ? row(t('modes.counts'), game.hit, (hit) => onChange({ hit }), [
          { value: 'any', label: t('modes.everyHit') },
          { value: 'double', label: t('match.double') },
          { value: 'triple', label: t('match.triple') },
        ])
      : null,
    game.mode === 'killer' ? row(t('modes.livesLabel'), String(game.lives), (n) => onChange({ lives: Number(n) }), counts([3, 5])) : null,
    game.mode === 'checkout' && game.program !== 'catch40' ? (
      <>
        {row(t('modes.attemptsLabel'), String(game.attempts), (n) => onChange({ attempts: Number(n) }), counts([10, 20, 50]))}
        {row(t('modes.visitsPerAttempt'), String(game.attemptVisits), (n) => onChange({ attemptVisits: Number(n) }), counts([1, 2, 3]))}
        {row(t('newMatch.outRule'), game.outRule, (outRule) => onChange({ outRule }), rules)}
      </>
    ) : null,
    game.mode === 'targets' ? (
      <>
        {game.aim === 'own' ? null : row(t('modes.counts'), game.ring, (ring) => onChange(ring === 'T' && game.aim === 25 ? { ring, aim: 20 } : { ring }), [
          { value: 'S', label: t('modes.everyHit') },
          { value: 'D', label: t('match.double') },
          { value: 'T', label: t('match.triple') },
        ])}
        {row(t('match.statsColVisits'), String(game.exerciseVisits), (n) => onChange({ exerciseVisits: Number(n) }), counts([10, 20, 50]))}
      </>
    ) : null,
  ].filter(Boolean)
  // Alone a game is played once, like a program. Then there may be nothing to set.
  const rows = details.length > 0 || !solo

  return (
    <div className="stack">
      {solo ? (
        <>
          <Section title={t('modes.programs')}>
            <Choices
              columns={2}
              ariaLabel={t('modes.programs')}
              value={game.mode}
              onChange={(mode) => onChange({ mode })}
              options={modes(TRAINING_PROGRAMS)}
            />
          </Section>
          <Section title={t('modes.games')}>
            <Choices
              ariaLabel={t('modes.games')}
              value={game.mode}
              onChange={(mode) => onChange({ mode })}
              options={modes(TRAINING_GAMES)}
            />
          </Section>
        </>
      ) : (
        <Choices ariaLabel={t('newMatch.mode')} value={game.mode} onChange={(mode) => onChange({ mode })} options={modes(legGames ? MATCH_MODES.filter(isLegGame) : MATCH_MODES)} />
      )}

      <Block className="block-rows">
        <button type="button" className="menu-row" onClick={() => setGuideOpen(true)}>
          <IconBook size={22} />
          <span className="grow">{t('guide.open')}</span>
          <span className="muted">{guideName}</span>
          <IconChevronRight size={18} />
        </button>
      </Block>
      <GuideDialog
        guide={guide}
        name={guideName}
        solo={solo}
        places={places}
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
      />

      {game.mode === 'checkout' ? (
        <Field label={t('modes.program')} htmlFor="checkout-program">
          <SelectInput
            id="checkout-program"
            value={game.program}
            onChange={(e) => onChange({ program: e.target.value as GameSetup['program'] })}
          >
            {(['catch40', 'ladder', 'fixed', 'random'] as const).map((p) => (
              <option key={p} value={p}>
                {t(`modes.${p}`)}
              </option>
            ))}
          </SelectInput>
        </Field>
      ) : null}
      {game.mode === 'custom'
        ? numberField('custom-start', t('newMatch.customStart'), game.customStart, 9999, (customStart) => onChange({ customStart }))
        : null}
      {game.mode === 'checkout' && game.program === 'fixed'
        ? numberField('checkout-target', t('match.rest'), game.checkoutTarget, 501, (checkoutTarget) => onChange({ checkoutTarget }))
        : null}
      {game.mode === 'checkout' && game.program === 'ladder'
        ? numberField('ladder-start', t('newMatch.customStart'), game.ladderStart, 501, (ladderStart) => onChange({ ladderStart }))
        : null}
      {game.mode === 'targets' ? (
        <Field label={t('modes.target')} htmlFor="exercise-target">
          <SelectInput
            id="exercise-target"
            value={String(game.aim)}
            onChange={(e) => onChange({ aim: e.target.value === 'all' || e.target.value === 'own' ? e.target.value : Number(e.target.value) })}
          >
            {Array.from({ length: 20 }, (_, i) => 20 - i).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            <option value={25} disabled={game.ring === 'T'}>{t('match.bull')}</option>
            <option value="all">{t('modes.inTurn')}</option>
            <option value="own">{t('modes.ownTargets')}</option>
          </SelectInput>
        </Field>
      ) : null}
      {game.mode === 'targets' && game.aim === 'own' ? (
        <TargetList targets={game.targets} onChange={(targets) => onChange({ targets })} />
      ) : null}

      {rows ? (
        <Block className="block-rows">
          {details.map((detail, i) => (
            <Fragment key={i}>{detail}</Fragment>
          ))}
          {solo ? null : (
            <div className="option-row">
              <span>
                {t('newMatch.format')}
                {bestOf ? null : <Hint about={t('newMatch.format')}>{t('newMatch.bestOfHint')}</Hint>}
              </span>
              <SegmentedControl
                ariaLabel={t('newMatch.format')}
                value={game.formatType}
                onChange={(formatType) =>
                  onChange(formatType === 'best_of' ? { formatType, legs: nextOdd(game.legs), sets: nextOdd(game.sets) } : { formatType })
                }
                options={[
                  { value: 'first_to', label: t('newMatch.firstTo') },
                  { value: 'best_of', label: t('newMatch.bestOf'), disabled: !bestOf },
                ]}
              />
            </div>
          )}
          {solo && !legGame ? null : (
            <Stepper
              label={t('newMatch.legs')}
              value={game.legs}
              min={1}
              max={99}
              onStep={(d) => onChange({ legs: stepped(game.legs, d) })}
            />
          )}
          {solo ? null : (
            <Stepper
              label={t('newMatch.sets')}
              value={game.sets}
              min={1}
              max={99}
              onStep={(d) => onChange({ sets: stepped(game.sets, d) })}
            />
          )}
          {places ? (
            <Toggle id="places-toggle" label={t('newMatch.playPlaces')} hint={t('newMatch.placesHint')} checked={game.places} onChange={(on) => onChange({ places: on })} />
          ) : null}
        </Block>
      ) : null}
    </div>
  )
}

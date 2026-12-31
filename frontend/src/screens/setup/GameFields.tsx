import { useTranslation } from 'react-i18next'
import type { SegmentRule } from '../../engine'
import { Block, Choices, Field, SegmentedControl, Stepper, TextInput } from '../../ui/primitives'
import { MODES, type GameSetup } from './useGameSetup'
import './Setup.css'

/** What is played and for how long, the same for a match and for training. */
export function GameFields({
  game,
  onChange,
  solo = false,
  bestOf = false,
}: {
  game: GameSetup
  onChange: (part: Partial<GameSetup>) => void
  /** Alone there is nobody to win sets against and no cut-throat. */
  solo?: boolean
  bestOf?: boolean
}) {
  const { t } = useTranslation()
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
  const nextOdd = (value: number) => (value % 2 === 0 ? Math.min(99, value + 1) : value)

  return (
    <div className="stack">
      <Choices
        ariaLabel={t('newMatch.mode')}
        value={game.mode}
        onChange={(mode) => onChange({ mode })}
        options={MODES.map((m) => ({ value: m, label: m === 'custom' ? 'X01' : m === 'cricket' ? 'Cricket' : m }))}
      />

      {game.mode === 'custom' ? (
        <Field label={t('newMatch.customStart')} htmlFor="custom-start">
          <TextInput
            id="custom-start"
            type="number"
            inputMode="numeric"
            min={2}
            max={9999}
            value={game.customStart}
            onChange={(e) => onChange({ customStart: e.target.value })}
          />
        </Field>
      ) : null}

      <Block className="block-rows">
        {game.mode === 'cricket' ? (
          <div className="option-row">
            <span>{t('newMatch.cricketVariant')}</span>
            <SegmentedControl
              ariaLabel={t('newMatch.cricketVariant')}
              value={game.variant}
              onChange={(variant) => onChange({ variant })}
              options={solo ? variants.filter((v) => v.value !== 'cutthroat') : variants}
            />
          </div>
        ) : (
          <>
            <div className="option-row">
              <span>{t('newMatch.inRule')}</span>
              <SegmentedControl ariaLabel={t('newMatch.inRule')} value={game.inRule} onChange={(inRule) => onChange({ inRule })} options={rules} />
            </div>
            <div className="option-row">
              <span>{t('newMatch.outRule')}</span>
              <SegmentedControl ariaLabel={t('newMatch.outRule')} value={game.outRule} onChange={(outRule) => onChange({ outRule })} options={rules} />
            </div>
          </>
        )}
        {solo ? null : (
          <div className="option-row">
            <span>{t('newMatch.format')}</span>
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
        <Stepper
          label={t('newMatch.legs')}
          value={game.legs}
          min={1}
          max={99}
          onStep={(d) => onChange({ legs: stepped(game.legs, d) })}
        />
        {solo ? null : (
          <Stepper
            label={t('newMatch.sets')}
            value={game.sets}
            min={1}
            max={99}
            onStep={(d) => onChange({ sets: stepped(game.sets, d) })}
          />
        )}
      </Block>
      {!solo && !bestOf ? <p className="small muted">{t('newMatch.bestOfHint')}</p> : null}
    </div>
  )
}

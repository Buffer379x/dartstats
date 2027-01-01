import { useTranslation } from 'react-i18next'
import type { Target } from '../../engine'
import { IconClose } from '../../ui/icons'
import { targetLabel } from '../../ui/modes'
import { Field, SelectInput } from '../../ui/primitives'
import { MAX_TARGETS } from './useGameSetup'

const NUMBERS = Array.from({ length: 20 }, (_, i) => 20 - i)
const GROUPS: { name: string; targets: Target[] }[] = [
  { name: 'match.double', targets: [...NUMBERS.map((n): Target => `D${n}`), 'DB'] },
  { name: 'match.triple', targets: NUMBERS.map((n): Target => `T${n}`) },
  { name: 'modes.everyHit', targets: [...NUMBERS.map((n): Target => `S${n}`), 'SB'] },
]

/** What an exercise of one's own is thrown at, in this order. */
export function TargetList({ targets, onChange }: { targets: Target[]; onChange: (targets: Target[]) => void }) {
  const { t } = useTranslation()
  return (
    <>
      {targets.length > 0 ? (
        <ol className="chips">
          {targets.map((target) => (
            <li key={target}>
              <button
                type="button"
                className="chip"
                aria-label={t('newMatch.remove', { name: targetLabel(target) })}
                onClick={() => onChange(targets.filter((other) => other !== target))}
              >
                {targetLabel(target)}
                <IconClose size={16} />
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      {targets.length < MAX_TARGETS ? (
        <Field label={t('modes.addTarget')} htmlFor="add-target">
          <SelectInput id="add-target" value="" onChange={(e) => onChange([...targets, e.target.value as Target])}>
            <option value="" disabled>
              {t('modes.chooseTarget')}
            </option>
            {GROUPS.map((group) => (
              <optgroup key={group.name} label={t(group.name)}>
                {group.targets.filter((target) => !targets.includes(target)).map((target) => (
                  <option key={target} value={target}>
                    {targetLabel(target)}
                  </option>
                ))}
              </optgroup>
            ))}
          </SelectInput>
        </Field>
      ) : null}
    </>
  )
}

import { useTranslation } from 'react-i18next'
import type { SavedProgram } from '../api/types'
import type { GameConfig } from '../engine'
import { IconCheck } from '../ui/icons'
import { formatConfigSummary, isSameSetup } from '../ui/modes'
import { Block, Section } from '../ui/primitives'
import './AdviceList.css'

/** The trainings somebody has saved. A tap fills in the form, nothing starts by itself. */
export function ProgramList({ programs, config, onChoose }: { programs: SavedProgram[]; config: GameConfig; onChoose: (program: SavedProgram) => void }) {
  const { t } = useTranslation()
  return (
    <Section title={t('programs.title')}>
      <Block className="block-rows">
        {programs.map((p) => {
          const chosen = isSameSetup(p.config, config)
          return (
            <button key={p.name} type="button" className="menu-row advice" aria-pressed={chosen} onClick={() => onChoose(p)}>
              <span>
                <span className="strong">{p.name}</span>
                <span className="small muted">{formatConfigSummary(p.config)}</span>
              </span>
              {chosen ? <IconCheck size={20} /> : null}
            </button>
          )
        })}
      </Block>
    </Section>
  )
}

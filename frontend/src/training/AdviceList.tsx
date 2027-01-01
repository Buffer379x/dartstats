import { useTranslation } from 'react-i18next'
import type { GameConfig } from '../engine'
import { fmtDec, fmtInt, fmtPct, formatDoubleLabel } from '../ui/format'
import { formatConfigSummary, programKey } from '../ui/modes'
import { IconCheck } from '../ui/icons'
import { Block, Section } from '../ui/primitives'
import { ADVICE_DAYS, ENOUGH, type Advice } from './advice'
import './AdviceList.css'

/** What to train, with the figures that speak for it. A tap fills in the form, nothing starts by itself. */
export function AdviceList({ advice, config, onChoose }: { advice: Advice[] | null; config: GameConfig; onChoose: (config: GameConfig) => void }) {
  const { t } = useTranslation()
  const reason = (a: Advice): string => {
    switch (a.reason) {
      case 'finishing':
        return t('advice.finishing', { rate: fmtPct(a.rate, 0), hits: fmtInt(a.hits), attempts: fmtInt(a.attempts), usual: fmtPct(a.usual, 0) })
      case 'double':
        return t('advice.double', { double: formatDoubleLabel(a.segment), hits: fmtInt(a.hits), attempts: fmtInt(a.attempts), others: fmtPct(a.others, 0) })
      case 'triple':
        return t('advice.triple', { rate: fmtPct(a.rate, 0), darts: fmtInt(a.darts), usual: fmtPct(a.usual, 0) })
      case 'endgame':
        return t('advice.endgame', { first9: fmtDec(a.first9, 1), average: fmtDec(a.average, 1) })
      case 'balanced':
        return t('advice.balanced')
    }
  }
  return (
    <Section title={t('advice.title')}>
      {advice === null ? (
        <p className="muted">{t('advice.tooLittle', { attempts: ENOUGH.attempts, darts: ENOUGH.darts, days: ADVICE_DAYS })}</p>
      ) : (
        <Block className="block-rows">
          {advice.map((a) => {
            const chosen = programKey(a.config) === programKey(config)
            return (
            <button
              key={a.reason}
              type="button"
              className="menu-row advice"
              aria-pressed={chosen}
              onClick={() => onChoose(a.config)}
            >
              <span>
                <span className="strong">{formatConfigSummary(a.config)}</span>
                <span className="small muted">{reason(a)}</span>
              </span>
              {chosen ? <IconCheck size={20} /> : null}
            </button>
            )
          })}
        </Block>
      )}
    </Section>
  )
}

import { useTranslation } from 'react-i18next'
import { fmtDate, fmtMonth } from '../../ui/format'
import type { Step } from './periods'

/** In words, which time a point or bar of a chart stands for. */
export function usePeriodLabel(step: Step): (date: string) => string {
  const { t } = useTranslation()
  if (step === 'month') return fmtMonth
  return step === 'week' ? (date) => t('stats.weekOf', { date: fmtDate(date) }) : fmtDate
}

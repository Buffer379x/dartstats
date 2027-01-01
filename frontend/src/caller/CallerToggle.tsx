import { useTranslation } from 'react-i18next'
import { Toggle } from '../ui/primitives'
import { setCaller, useCallerSetting } from './useCaller'

export function CallerToggle({ id }: { id: string }) {
  const { t } = useTranslation()
  const { enabled, available } = useCallerSetting()
  return (
    <>
      <Toggle id={id} label={t('caller.title')} checked={enabled} disabled={!available} onChange={setCaller} />
      {available ? null : <p className="small muted caller-hint">{t('caller.noVoice')}</p>}
    </>
  )
}

import { useTranslation } from 'react-i18next'
import { Toggle } from '../ui/primitives'
import { setCaller, setCallerNames, useCallerSetting } from './useCaller'

export function CallerToggle({ id }: { id: string }) {
  const { t } = useTranslation()
  const { enabled, available, withNames } = useCallerSetting()
  return (
    <>
      <Toggle id={id} label={t('caller.title')} checked={enabled} disabled={!available} onChange={setCaller} />
      {enabled ? <Toggle id={`${id}-names`} label={t('caller.names')} checked={withNames} onChange={setCallerNames} /> : null}
      {available ? null : <p className="small muted caller-hint">{t('caller.noVoice')}</p>}
    </>
  )
}

import { useTranslation } from 'react-i18next'
import { Button, SelectInput, Setting, Toggle } from '../ui/primitives'
import { RECORDED } from './recorded'
import { setCaller, setCallerNames, setCallerVoice, useCallerSetting, type CallerVoice } from './useCaller'

/** Everything about the calls of this device, as rows of a panel. */
export function CallerToggle({ id }: { id: string }) {
  const { t } = useTranslation()
  const { enabled, available, voice, deviceVoice, withNames, pack } = useCallerSetting()
  const recorded = voice !== 'device'
  return (
    <>
      <Toggle
        id={id}
        label={t('caller.title')}
        hint={t(available ? 'caller.hint' : 'caller.noVoice')}
        checked={enabled}
        disabled={!available}
        onChange={setCaller}
      />
      {enabled ? (
        <>
          <Setting
            label={t('caller.voice')}
            hint={
              <span role="status">
                {t(pack === 'loading' ? 'caller.loading' : pack === 'failed' ? 'caller.failed' : recorded ? 'caller.voiceHint' : 'caller.deviceHint')}
              </span>
            }
            wide
            htmlFor={`${id}-voice`}
          >
            <div className="row">
              <SelectInput id={`${id}-voice`} value={voice} onChange={(e) => setCallerVoice(e.target.value as CallerVoice)}>
                {[...RECORDED, ...(deviceVoice ? (['device'] as const) : [])].map((v) => (
                  <option key={v} value={v}>
                    {t(`caller.voices.${v}`)}
                  </option>
                ))}
              </SelectInput>
              <Button onClick={() => setCallerVoice(voice)}>{t(pack === 'failed' ? 'common.retry' : 'caller.listen')}</Button>
            </div>
          </Setting>
          <Toggle
            id={`${id}-names`}
            label={t('caller.names')}
            hint={recorded ? t(deviceVoice ? 'caller.namesByDevice' : 'caller.namesMissing') : undefined}
            checked={withNames}
            disabled={!deviceVoice}
            onChange={setCallerNames}
          />
        </>
      ) : null}
    </>
  )
}

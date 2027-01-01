import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api/endpoints'
import type { Goal } from '../api/types'
import { useSession } from '../app/session'
import { errorText } from '../ui/format'
import { Modal } from '../ui/Modal'
import { Button, Field, SegmentedControl, SelectInput, TextInput } from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { goalKey, KINDS, PERIODS } from './goals'

/** Sets a goal or changes one. A goal for the same thing in the same period takes the place of the old one. */
export function GoalDialog({ goals, known, onClose }: { goals: Goal[]; known: Goal | null; onClose: () => void }) {
  const { t } = useTranslation()
  const { setMe } = useSession()
  const toast = useToast()
  const [period, setPeriod] = useState<Goal['period']>(known?.period ?? 'week')
  const [kind, setKind] = useState<Goal['kind']>(known?.kind ?? 'matches')
  const [target, setTarget] = useState(known ? String(known.target) : '')
  const valid = /^[1-9]\d{0,3}$/.test(target.trim())

  const save = useMutation({
    mutationKey: ['settings'],
    scope: { id: 'settings' },
    mutationFn: (next: Goal[]) => api.updateMe({ settings: { goals: next } }),
    onSuccess: (me) => {
      setMe(me)
      toast.show(t('common.saved'), 'primary')
      onClose()
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })
  const others = (...gone: (Goal | null)[]) => goals.filter((g) => gone.every((other) => !other || goalKey(other) !== goalKey(g)))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    const goal = { period, kind, target: Number(target) }
    save.mutate([...others(known, goal), goal])
  }

  return (
    <Modal open title={t(known ? 'goals.edit' : 'goals.add')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <SegmentedControl
          full
          ariaLabel={t('goals.period')}
          value={period}
          onChange={setPeriod}
          options={PERIODS.map((value) => ({ value, label: t(`goals.every.${value}`) }))}
        />
        <Field label={t('goals.kind')} htmlFor="goal-kind">
          <SelectInput id="goal-kind" value={kind} onChange={(e) => setKind(e.target.value as Goal['kind'])}>
            {KINDS.map((value) => (
              <option key={value} value={value}>
                {t(`goals.kinds.${value}`)}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label={t('goals.target')} htmlFor="goal-target" error={target && !valid ? t('goals.targetInvalid') : null}>
          <TextInput id="goal-target" inputMode="numeric" maxLength={4} value={target} onChange={(e) => setTarget(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" size="lg" full disabled={save.isPending || !valid}>
          {t('common.save')}
        </Button>
        {known ? (
          <Button variant="danger" full disabled={save.isPending} onClick={() => save.mutate(others(known))}>
            {t('goals.remove')}
          </Button>
        ) : null}
      </form>
    </Modal>
  )
}

import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api/endpoints'
import type { SavedProgram } from '../api/types'
import { useSession } from '../app/session'
import type { GameConfig } from '../engine'
import { errorText } from '../ui/format'
import { Modal } from '../ui/Modal'
import { formatConfigSummary } from '../ui/modes'
import { Button, Field, TextInput } from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { MAX_NAME, MAX_PROGRAMS, named, withProgram } from './programs'

/** Gives what is set in the form a name, or renames and removes what is saved already. */
export function ProgramDialog({ programs, config, known, name: first, onClose }: {
  programs: SavedProgram[]
  config: GameConfig
  /** The saved program that is set in the form. */
  known: SavedProgram | null
  /** What the name begins with. */
  name: string
  onClose: (name: string) => void
}) {
  const { t } = useTranslation()
  const { setMe } = useSession()
  const toast = useToast()
  const [name, setName] = useState(first)
  const others = programs.filter((p) => p !== known)
  const replaced = named(others, name)
  const next = withProgram(others, { name, config })
  const full = next.length > MAX_PROGRAMS

  const save = useMutation({
    mutationKey: ['settings'],
    scope: { id: 'settings' },
    mutationFn: (list: SavedProgram[]) => api.updateMe({ settings: { programs: list } }),
    onSuccess: (me, list) => {
      setMe(me)
      toast.show(t('common.saved'), 'primary')
      onClose(named(list, name)?.name ?? '')
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || full) return
    // A new name leaves the program where it stands in the list.
    save.mutate(known && !replaced ? programs.map((p) => (p === known ? { name: name.trim(), config } : p)) : next)
  }

  return (
    <Modal open title={t(known ? 'programs.edit' : 'programs.save')} onClose={() => onClose(first)}>
      <form className="stack" onSubmit={submit}>
        <p className="muted">{formatConfigSummary(config)}</p>
        <Field
          label={t('programs.name')}
          htmlFor="program-name"
          error={full ? t('programs.full', { max: MAX_PROGRAMS }) : null}
          hint={replaced ? t('programs.replaces', { name: replaced.name }) : undefined}
        >
          <TextInput id="program-name" autoComplete="off" maxLength={MAX_NAME} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" size="lg" full disabled={save.isPending || !name.trim() || full}>
          {t('common.save')}
        </Button>
        {known ? (
          <Button variant="danger" full disabled={save.isPending} onClick={() => save.mutate(others)}>
            {t('programs.remove')}
          </Button>
        ) : null}
      </form>
    </Modal>
  )
}

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api/endpoints'
import type { Player } from '../api/types'
import { forgetGhosts } from '../app/ghosts'
import { errorText } from '../ui/format'
import { Modal } from '../ui/Modal'
import { usePasswordConfirm } from '../ui/PasswordConfirm'
import { Block, Button, Field, Section, SelectInput, Setting, Toggle } from '../ui/primitives'
import { useToast } from '../ui/Toast'

/** An action that cannot be taken back. Afterwards nothing on the screen is up to date any more. */
function useFinalAction<T>(run: (input: T) => Promise<void>, message: string, onDone: () => void) {
  const queries = useQueryClient()
  const toast = useToast()
  const { withPasswordConfirm } = usePasswordConfirm()
  return useMutation({
    // Without a connection it fails at once instead of running later without being asked for again.
    networkMode: 'always',
    mutationFn: (input: T) => withPasswordConfirm(() => run(input)),
    onSuccess: () => {
      forgetGhosts(queries)
      void queries.invalidateQueries()
      toast.show(message, 'primary')
      onDone()
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })
}

/** Empties the statistics of one player. */
export function ResetPlayerDialog({
  player,
  own = false,
  onClose,
}: {
  player: { id: string; name: string } | null
  own?: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const reset = useFinalAction((id: string) => api.resetPlayer(id), t('players.resetDone'), onClose)
  return (
    <Modal
      open={player !== null}
      title={own ? t('players.resetOwnTitle') : t('players.resetTitle', { name: player?.name })}
      dismissible={!reset.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={reset.isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={reset.isPending} onClick={() => player && reset.mutate(player.id)}>
            {t('players.resetConfirm')}
          </Button>
        </>
      }
    >
      <p className="muted">{t('players.resetDesc')}</p>
    </Modal>
  )
}

/** Moves everything a guest has played to another profile. */
export function MergeDialog({ guest, targets, onClose }: { guest: Player | null; targets: Player[]; onClose: () => void }) {
  return guest ? <MergeForm key={guest.id} guest={guest} targets={targets} onClose={onClose} /> : null
}

function MergeForm({ guest, targets, onClose }: { guest: Player; targets: Player[]; onClose: () => void }) {
  const { t } = useTranslation()
  const [into, setInto] = useState('')
  const target = targets.find((p) => p.id === into)
  const merge = useFinalAction((id: string) => api.mergeGuest(guest.id, id), t('players.mergeDone'), onClose)
  return (
    <Modal
      open
      title={t('players.mergeTitle', { name: guest.name })}
      dismissible={!merge.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={merge.isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={!target || merge.isPending} onClick={() => target && merge.mutate(target.id)}>
            {t('players.mergeConfirm')}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label={t('players.mergeInto')} htmlFor="merge-into">
          <SelectInput id="merge-into" value={into} disabled={merge.isPending} onChange={(e) => setInto(e.target.value)}>
            <option value="" disabled>
              {t('players.mergeChoose')}
            </option>
            {targets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.type === 'guest' ? `${p.name} (${t('common.guest')})` : p.name}
              </option>
            ))}
          </SelectInput>
        </Field>
        <p className="muted">
          {target ? t('players.mergeDesc', { guest: guest.name, target: target.name }) : t('players.mergeHint', { guest: guest.name })}
        </p>
      </div>
    </Modal>
  )
}

/** For administrators: back to an empty DartStats, for example after trying it out. */
export function ResetAllSection() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [guests, setGuests] = useState(false)
  const reset = useFinalAction((all: boolean) => api.admin.resetAll(all), t('admin.resetAllDone'), () => setOpen(false))
  return (
    <Section title={t('admin.data')}>
      <Block className="block-rows">
        <Setting label={t('admin.empty')} hint={t('admin.resetAllHint')}>
          <Button
            variant="danger-soft"
            onClick={() => {
              setGuests(false)
              setOpen(true)
            }}
          >
            {t('admin.resetAll')}
          </Button>
        </Setting>
      </Block>
      <Modal
        open={open}
        title={t('admin.resetAllTitle')}
        dismissible={!reset.isPending}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="ghost" disabled={reset.isPending} onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" disabled={reset.isPending} onClick={() => reset.mutate(guests)}>
              {reset.isPending ? t('admin.resetAllBusy') : t('admin.resetAllConfirm')}
            </Button>
          </>
        }
      >
        <div className="stack">
          <p>{t('admin.resetAllGone')}</p>
          <Block className="block-rows">
            <Toggle id="reset-guests" label={t('admin.resetAllGuests')} checked={guests} disabled={reset.isPending} onChange={setGuests} />
          </Block>
          <p className="muted">{t('admin.resetAllStays')}</p>
        </div>
      </Modal>
    </Section>
  )
}

import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api/endpoints'
import type { Player } from '../api/types'
import { forgetPlayed } from '../app/ghosts'
import { useSession } from '../app/session'
import { errorText } from '../ui/format'
import { Modal } from '../ui/Modal'
import { usePasswordConfirm } from '../ui/PasswordConfirm'
import { Button, Field, SelectInput, TextInput } from '../ui/primitives'
import { useToast } from '../ui/Toast'

/**
 * An action that cannot be taken back. Afterwards nothing on the screen is up to date any more.
 * told: whether what goes wrong is reported here, and not by whoever asked.
 */
export function useFinalAction<T>(run: (input: T) => Promise<void>, message: string, onDone: () => void, told = true) {
  const queries = useQueryClient()
  const { retry: reloadAccount } = useSession()
  const toast = useToast()
  const { withPasswordConfirm } = usePasswordConfirm()
  return useMutation({
    // Without a connection it fails at once instead of running later without being asked for again.
    networkMode: 'always',
    mutationFn: (input: T) => withPasswordConfirm(() => run(input)),
    onSuccess: () => {
      forgetPlayed(queries)
      void queries.invalidateQueries()
      // Whether there are test data is part of the account.
      reloadAccount()
      toast.show(message, 'primary')
      onDone()
    },
    onError: (err) => {
      if (told) toast.show(errorText(err), 'danger')
    },
  })
}

/** Empties the statistics of one player. */
export function ResetPlayerDialog({ player, onClose }: { player: { id: string; name: string } | null; onClose: () => void }) {
  const { t } = useTranslation()
  const reset = useFinalAction((id: string) => api.resetPlayer(id), t('players.resetDone'), onClose)
  return (
    <Modal
      open={player !== null}
      title={t('players.resetTitle', { name: player?.name })}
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

/** The own statistics. The password is asked for every time, whenever it was entered last. */
export function ResetOwnDialog({ open, playerId, onClose }: { open: boolean; playerId: string; onClose: () => void }) {
  return open ? <ResetOwnForm playerId={playerId} onClose={onClose} /> : null
}

function ResetOwnForm({ playerId, onClose }: { playerId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const [password, setPassword] = useState('')
  const reset = useFinalAction((given: string) => api.resetPlayer(playerId, given), t('players.resetDone'), onClose, false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (password && !reset.isPending) reset.mutate(password)
  }
  return (
    <Modal
      open
      title={t('players.resetOwnTitle')}
      dismissible={!reset.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" disabled={reset.isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="reset-own" variant="danger" disabled={!password || reset.isPending}>
            {t('players.resetConfirm')}
          </Button>
        </>
      }
    >
      <form id="reset-own" className="stack" onSubmit={submit}>
        <p className="muted">{t('players.resetDesc')}</p>
        <Field label={t('common.passwordLabel')} htmlFor="reset-password" error={reset.isError ? errorText(reset.error) : null}>
          <TextInput
            id="reset-password"
            type="password"
            autoComplete="current-password"
            value={password}
            disabled={reset.isPending}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
      </form>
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

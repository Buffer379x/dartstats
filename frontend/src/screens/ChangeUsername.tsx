import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import { useMe, useSession } from '../app/session'
import { errorText } from '../ui/format'
import { Modal } from '../ui/Modal'
import { Button, Field, TextInput } from '../ui/primitives'
import { useToast } from '../ui/Toast'

const ALLOWED = /^[a-z0-9._-]{1,64}$/i

/** The name for signing in. The password goes with it, so that an unattended device cannot lock its owner out. */
export function ChangeUsername({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Modal open={open} title={t('profile.changeUsername')} onClose={onClose}>
      {open ? <UsernameForm onDone={onClose} /> : null}
    </Modal>
  )
}

function UsernameForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation()
  const me = useMe()
  const { setMe } = useSession()
  const toast = useToast()
  const [username, setUsername] = useState(me.username)
  const [password, setPassword] = useState('')
  const clean = username.trim()
  const invalid = clean !== '' && !ALLOWED.test(clean)

  const change = useMutation({
    // One after the other with the settings: every answer holds the whole account.
    scope: { id: 'settings' },
    mutationFn: () => api.changeUsername({ username: clean, password }),
    onSuccess: (updated) => {
      setMe(updated)
      onDone()
      toast.show(t('profile.usernameChanged', { username: updated.username }), 'primary')
    },
  })
  const wrongPassword = change.error instanceof ApiError && change.error.code === 'invalid_credentials'

  const submit = (e: FormEvent) => {
    e.preventDefault()
    change.mutate()
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p className="muted">{t('profile.usernameHint')}</p>
      <Field
        label={t('profile.newUsername')}
        htmlFor="username-new"
        hint={t('profile.usernameRules')}
        error={invalid ? t('profile.usernameRules') : change.error && !wrongPassword ? errorText(change.error) : null}
      >
        <TextInput
          id="username-new"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={64}
          value={username}
          onChange={(e) => {
            setUsername(e.target.value)
            change.reset()
          }}
          disabled={change.isPending}
        />
      </Field>
      <Field label={t('profile.currentPassword')} htmlFor="username-password" error={wrongPassword ? t('profile.wrongPassword') : null}>
        <TextInput
          id="username-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value)
            change.reset()
          }}
          disabled={change.isPending}
        />
      </Field>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        full
        disabled={change.isPending || !password || !clean || invalid || clean.toLowerCase() === me.username}
      >
        {t('profile.changeUsername')}
      </Button>
    </form>
  )
}

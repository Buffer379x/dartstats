import { createContext, use, useCallback, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { ApiErrorBody } from '../api/types'
import { errorText } from './format'
import { Modal } from './Modal'
import { Button, Field, TextInput } from './primitives'

interface PasswordConfirmApi {
  /** Runs an API action, prompting for password confirmation if the server requires it. */
  withPasswordConfirm<T>(action: () => Promise<T>): Promise<T>
  /** Downloads a file from an endpoint that may respond with 403 password_confirmation_required. */
  downloadProtected(url: string, filename: string): Promise<void>
}

const Context = createContext<PasswordConfirmApi | null>(null)

export function PasswordConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const resolver = useRef<((confirmed: boolean) => void) | null>(null)

  const askPassword = useCallback((): Promise<boolean> => {
    setPassword('')
    setError(null)
    setOpen(true)
    return new Promise((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const finish = useCallback((ok: boolean) => {
    setOpen(false)
    setPassword('')
    setError(null)
    const r = resolver.current
    resolver.current = null
    r?.(ok)
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!password) return
    setBusy(true)
    setError(null)
    try {
      await api.confirmPassword(password)
      finish(true)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const withPasswordConfirm = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      try {
        return await action()
      } catch (err) {
        if (err instanceof ApiError && err.code === 'password_confirmation_required') {
          const confirmed = await askPassword()
          if (!confirmed) throw err
          return await action()
        }
        throw err
      }
    },
    [askPassword],
  )

  const downloadProtected = useCallback(
    async (url: string, filename: string): Promise<void> => {
      const fetchFile = async (): Promise<Blob> => {
        let response: Response
        try {
          response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
        } catch {
          throw new ApiError(0, 'offline')
        }
        if (!response.ok) {
          const json = response.headers.get('content-type')?.includes('json')
            ? ((await response.json().catch(() => null)) as ApiErrorBody | null)
            : null
          throw new ApiError(response.status, json?.code ?? 'request_failed', json)
        }
        return await response.blob()
      }

      const blob = await withPasswordConfirm(fetchFile)
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    },
    [withPasswordConfirm],
  )

  const value = useMemo(
    () => ({ withPasswordConfirm, downloadProtected }),
    [withPasswordConfirm, downloadProtected],
  )

  return (
    <Context value={value}>
      {children}
      <Modal
        open={open}
        title={t('common.passwordConfirmTitle')}
        onClose={() => finish(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => finish(false)} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" type="submit" form="password-confirm-form" disabled={busy || !password}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <form id="password-confirm-form" className="stack" onSubmit={submit}>
          <p className="muted">{t('common.passwordConfirmDesc')}</p>
          <Field label={t('common.passwordLabel')} htmlFor="confirm-password-input" error={error}>
            <TextInput
              id="confirm-password-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
          </Field>
        </form>
      </Modal>
    </Context>
  )
}

export function usePasswordConfirm(): PasswordConfirmApi {
  const ctx = use(Context)
  if (!ctx) throw new Error('PasswordConfirmProvider is missing')
  return ctx
}

import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../api/endpoints'
import { useSession } from '../app/session'
import { errorText } from '../ui/format'
import { BrandMark, IconOffline, IconWarning } from '../ui/icons'
import { Button, Card, Field, TextInput, Toggle } from '../ui/primitives'
import './Auth.css'

export function AuthScreen({ bannerMessage }: { bannerMessage?: string | null }) {
  const { t } = useTranslation()
  const { state, accept, unsyncedMatches, retry } = useSession()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [unsyncedCount, setUnsyncedCount] = useState(0)

  const expired = state.status === 'anonymous' && state.expired
  const offline = state.status === 'anonymous' && state.offline

  useEffect(() => {
    if (!expired) return
    let active = true
    void unsyncedMatches()
      .then((count) => {
        if (active) setUnsyncedCount(count)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [expired, unsyncedMatches])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const cleanUser = username.trim()
    if (!cleanUser || !password) return
    setBusy(true)
    setError(null)
    try {
      const session = await api.login({ username: cleanUser, password, remember })
      await accept(session)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <BrandMark size={38} />
          <h1 className="auth-brand-name">{t('common.appName')}</h1>
        </div>

        {bannerMessage ? (
          <div className="notice notice-primary" role="status">
            <span>{bannerMessage}</span>
          </div>
        ) : null}

        {offline ? (
          <div className="notice notice-warning" role="status">
            <IconOffline size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="stack-sm" style={{ flex: 1 }}>
              <span>{t('auth.offlineNotice')}</span>
              <div>
                <Button variant="secondary" size="sm" onClick={retry}>
                  {t('common.retry')}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {expired ? (
          <div className="notice notice-warning" role="status">
            <IconWarning size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              {unsyncedCount > 0
                ? t('auth.expiredUnsynced', { count: unsyncedCount })
                : t('auth.expiredNotice')}
            </span>
          </div>
        ) : null}

        <Card>
          <form className="stack" onSubmit={submit} noValidate>
            <h2 className="section-title">{t('auth.signInTitle')}</h2>

            <Field label={t('auth.username')} htmlFor="login-username">
              <TextInput
                id="login-username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={busy}
                required
              />
            </Field>

            <Field label={t('auth.password')} htmlFor="login-password">
              <TextInput
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
                required
              />
            </Field>

            <Toggle
              id="login-remember"
              label={t('auth.rememberMe')}
              checked={remember}
              onChange={setRemember}
              disabled={busy}
            />

            {error ? (
              <div className="notice notice-danger" role="alert">
                <span>{error}</span>
              </div>
            ) : null}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              full
              disabled={busy || !username.trim() || !password}
            >
              {busy ? t('auth.signingIn') : t('auth.signIn')}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  )
}

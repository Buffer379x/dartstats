import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api } from '../api/endpoints'
import { useSession } from '../app/session'
import { errorText } from '../ui/format'
import { BrandMark } from '../ui/icons'
import { Button, Field, Notice, TextInput, Toggle } from '../ui/primitives'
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
    <main className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <BrandMark size={44} />
          <h1 className="auth-brand-name">{t('common.appName')}</h1>
        </div>

        {bannerMessage ? (
          <Notice>
            <span>{bannerMessage}</span>
          </Notice>
        ) : null}

        {offline ? (
          <Notice tone="warning">
            <span>{t('auth.offlineNotice')}</span>
            <Button size="sm" onClick={retry}>
              {t('common.retry')}
            </Button>
          </Notice>
        ) : null}

        {expired ? (
          <Notice tone="warning">
            <span>{unsyncedCount > 0 ? t('auth.expiredUnsynced', { count: unsyncedCount }) : t('auth.expiredNotice')}</span>
          </Notice>
        ) : null}

        <form className="stack block" onSubmit={submit} noValidate>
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
            <Notice tone="danger" role="alert">
              <span>{error}</span>
            </Notice>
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
        <Link to="/tv" className="btn btn-ghost btn-full">
          {t('codes.tvEntry')}
        </Link>
        <Link to="/about" className="btn btn-ghost btn-full">
          {t('auth.about')}
        </Link>
      </div>
    </main>
  )
}

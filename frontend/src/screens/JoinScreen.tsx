import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import type { Locale } from '../api/types'
import { useSession } from '../app/session'
import { detectLocale } from '../i18n'
import { errorText, fmtDateTime } from '../ui/format'
import { BrandMark } from '../ui/icons'
import { Button, Card, ErrorState, Field, LoadingState, SegmentedControl, TextInput } from '../ui/primitives'
import './Auth.css'

type LinkInfo = { kind: 'register' | 'password_reset'; guestName: string | null; expiresAt: string }

export function JoinScreen({ onPasswordResetDone }: { onPasswordResetDone: (msg: string) => void }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { accept } = useSession()

  const [token] = useState(() => window.location.hash.replace(/^#/, '').trim())
  const [phase, setPhase] = useState<'loading' | 'ready' | 'invalid'>(() => (token ? 'loading' : 'invalid'))
  const [info, setInfo] = useState<LinkInfo | null>(null)
  const [loadError, setLoadError] = useState<string | null>(() => (token ? null : t('auth.missingToken')))

  // Register fields
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [locale, setLocale] = useState<Locale>(() => detectLocale())

  // Password fields (shared)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    let active = true
    void api
      .inspectLink(token)
      .then((res) => {
        if (!active) return
        setInfo(res)
        if (res.guestName) setName(res.guestName)
        setPhase('ready')
      })
      .catch((err) => {
        if (!active) return
        setPhase('invalid')
        setLoadError(errorText(err, 'auth.invalidLink'))
      })
    return () => {
      active = false
    }
  }, [token, t])

  const submitRegister = async (e: FormEvent) => {
    e.preventDefault()
    const cleanUser = username.trim()
    const cleanName = name.trim()
    if (!cleanUser || !cleanName) return
    if (password.length < 10) {
      setSubmitError(t('auth.passwordTooShort'))
      return
    }
    if (password !== confirm) {
      setSubmitError(t('auth.passwordsMismatch'))
      return
    }
    setBusy(true)
    setSubmitError(null)
    try {
      const session = await api.register({
        token,
        username: cleanUser,
        name: cleanName,
        password,
        locale,
      })
      await i18n.changeLanguage(locale)
      await accept(session)
      navigate('/', { replace: true })
    } catch (err) {
      setSubmitError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const submitReset = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 10) {
      setSubmitError(t('auth.passwordTooShort'))
      return
    }
    if (password !== confirm) {
      setSubmitError(t('auth.passwordsMismatch'))
      return
    }
    setBusy(true)
    setSubmitError(null)
    try {
      await api.resetPassword({ token, password })
      onPasswordResetDone(t('auth.resetSuccess'))
      navigate('/', { replace: true })
    } catch (err) {
      setSubmitError(errorText(err))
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

        <Card>
          {phase === 'loading' ? (
            <LoadingState />
          ) : phase === 'invalid' || !info ? (
            <div className="stack">
              <ErrorState message={loadError ?? t('auth.invalidLink')} />
              <Link to="/" className="btn btn-secondary btn-full">
                {t('auth.backToSignIn')}
              </Link>
            </div>
          ) : info.kind === 'register' ? (
            <form className="stack" onSubmit={submitRegister} noValidate>
              <div className="stack-sm">
                <h2 className="section-title">{t('auth.registerTitle')}</h2>
                <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                  {t('auth.linkExpires', { date: fmtDateTime(info.expiresAt) })}
                </p>
              </div>

              {info.guestName ? (
                <div className="notice notice-primary">
                  <span>{t('auth.registerGuestHint', { name: info.guestName })}</span>
                </div>
              ) : null}

              <Field label={t('auth.username')} htmlFor="reg-username">
                <TextInput
                  id="reg-username"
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

              <Field label={t('auth.displayName')} htmlFor="reg-name">
                <TextInput
                  id="reg-name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>

              <Field label={t('auth.language')}>
                <SegmentedControl
                  full
                  ariaLabel={t('auth.language')}
                  value={locale}
                  onChange={(v) => {
                    setLocale(v)
                    void i18n.changeLanguage(v)
                  }}
                  options={[
                    { value: 'de', label: t('profile.langDe') },
                    { value: 'en', label: t('profile.langEn') },
                  ]}
                />
              </Field>

              <Field label={t('auth.password')} htmlFor="reg-password" hint={t('auth.passwordHint')}>
                <TextInput
                  id="reg-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>

              <Field label={t('auth.confirmPassword')} htmlFor="reg-confirm">
                <TextInput
                  id="reg-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>

              {submitError ? (
                <div className="notice notice-danger" role="alert">
                  <span>{submitError}</span>
                </div>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                full
                disabled={busy || !username.trim() || !name.trim() || !password || !confirm}
              >
                {t('auth.createAccount')}
              </Button>
            </form>
          ) : (
            <form className="stack" onSubmit={submitReset} noValidate>
              <div className="stack-sm">
                <h2 className="section-title">{t('auth.resetTitle')}</h2>
                <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                  {t('auth.linkExpires', { date: fmtDateTime(info.expiresAt) })}
                </p>
              </div>

              <Field label={t('auth.newPassword')} htmlFor="reset-password" hint={t('auth.passwordHint')}>
                <TextInput
                  id="reset-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>

              <Field label={t('auth.confirmPassword')} htmlFor="reset-confirm">
                <TextInput
                  id="reset-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>

              {submitError ? (
                <div className="notice notice-danger" role="alert">
                  <span>{submitError}</span>
                </div>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                full
                disabled={busy || !password || !confirm}
              >
                {t('auth.savePassword')}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  )
}

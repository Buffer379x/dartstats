import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api } from '../api/endpoints'
import type { ConsentMode, Locale, ThemeChoice, UserSettings } from '../api/types'
import { useMe, useSession } from '../app/session'
import { errorText, formatDoubleLabel } from '../ui/format'
import {
  IconAdmin,
  IconArrowDown,
  IconArrowUp,
  IconChevronRight,
  IconClose,
  IconDownload,
  IconHistory,
  IconPlayers,
} from '../ui/icons'
import { useLayout } from '../ui/layout'
import { Modal } from '../ui/Modal'
import {
  Button,
  Card,
  Field,
  OfflineBanner,
  SegmentedControl,
  SelectInput,
  TextInput,
} from '../ui/primitives'
import { applyTheme } from '../ui/theme'
import { useToast } from '../ui/Toast'

const ALL_DOUBLES = [20, 16, 8, 18, 12, 10, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1, 25]

export function ProfileScreen() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const { state, setMe, unsyncedMatches, signOut } = useSession()
  const layout = useLayout()
  const toast = useToast()
  const offline = state.status === 'ready' && state.offline

  const [name, setName] = useState(me.name)
  const [savingName, setSavingName] = useState(false)
  const [addDoubleVal, setAddDoubleVal] = useState<string>('')

  // Password change
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changingPw, setChangingPw] = useState(false)
  const [pwError, setPwError] = useState<string | null>(null)

  // Sign out warning
  const [signOutWarnCount, setSignOutWarnCount] = useState<number | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  const patchSettings = async (partial: Partial<UserSettings>) => {
    if (partial.theme) applyTheme(partial.theme)
    if (partial.locale) void i18n.changeLanguage(partial.locale)
    try {
      const updated = await api.updateMe({ settings: partial })
      setMe(updated)
      toast.show(t('common.saved'), 'primary')
    } catch (err) {
      if (partial.theme) applyTheme(me.settings.theme)
      if (partial.locale) void i18n.changeLanguage(me.settings.locale)
      toast.show(errorText(err), 'danger')
    }
  }

  const saveName = async (e: FormEvent) => {
    e.preventDefault()
    const clean = name.trim()
    if (!clean || clean === me.name) return
    setSavingName(true)
    try {
      const updated = await api.updateMe({ name: clean })
      setMe(updated)
      toast.show(t('common.saved'), 'primary')
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setSavingName(false)
    }
  }

  const doubles = me.settings.preferredDoubles
  const availableDoubles = ALL_DOUBLES.filter((d) => !doubles.includes(d))

  const updateDoubles = (next: number[]) => {
    void patchSettings({ preferredDoubles: next })
  }

  const moveDouble = (index: number, dir: -1 | 1) => {
    const target = index + dir
    if (target < 0 || target >= doubles.length) return
    const next = [...doubles]
    ;[next[index], next[target]] = [next[target], next[index]]
    updateDoubles(next)
  }

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault()
    setPwError(null)
    if (newPassword.length < 10) {
      setPwError(t('auth.passwordTooShort'))
      return
    }
    if (newPassword !== confirmPassword) {
      setPwError(t('auth.passwordsMismatch'))
      return
    }
    setChangingPw(true)
    try {
      await api.changePassword({ currentPassword, password: newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.show(t('profile.passwordChanged'), 'primary')
    } catch (err) {
      setPwError(errorText(err))
    } finally {
      setChangingPw(false)
    }
  }

  const requestSignOut = async () => {
    const count = await unsyncedMatches()
    if (count > 0) {
      setSignOutWarnCount(count)
    } else {
      setSigningOut(true)
      await signOut()
    }
  }

  const confirmSignOut = async () => {
    setSigningOut(true)
    setSignOutWarnCount(null)
    await signOut()
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">
          {layout === 'phone' ? t('profile.title') : t('profile.settingsTitle')}
        </h1>
      </div>

      {offline ? <OfflineBanner /> : null}

      {/* Phone-only navigation links to Players, History, Admin */}
      {layout === 'phone' ? (
        <Card className="card-list">
          <Link to="/players" className="list-row">
            <span className="row">
              <IconPlayers size={20} style={{ color: 'var(--primary)' }} />
              <span style={{ fontWeight: 600, color: 'var(--text)' }}>{t('nav.players')}</span>
            </span>
            <IconChevronRight size={18} style={{ color: 'var(--text-muted)' }} />
          </Link>
          <Link to="/history" className="list-row">
            <span className="row">
              <IconHistory size={20} style={{ color: 'var(--primary)' }} />
              <span style={{ fontWeight: 600, color: 'var(--text)' }}>{t('nav.history')}</span>
            </span>
            <IconChevronRight size={18} style={{ color: 'var(--text-muted)' }} />
          </Link>
          {me.role === 'admin' ? (
            <Link to="/admin" className="list-row">
              <span className="row">
                <IconAdmin size={20} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 600, color: 'var(--text)' }}>{t('nav.admin')}</span>
              </span>
              <IconChevronRight size={18} style={{ color: 'var(--text-muted)' }} />
            </Link>
          ) : null}
        </Card>
      ) : null}

      <div className="grid-2-md">
        {/* Account */}
        <Card>
          <form className="stack" onSubmit={saveName}>
            <h2 className="card-title">{t('profile.account')}</h2>
            <Field label={t('profile.username')}>
              <TextInput value={me.username} readOnly disabled />
            </Field>
            <Field label={t('profile.displayName')} htmlFor="profile-name">
              <div className="row">
                <TextInput
                  id="profile-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={offline || savingName}
                />
                <Button
                  type="submit"
                  variant="primary"
                  disabled={offline || savingName || !name.trim() || name.trim() === me.name}
                >
                  {t('common.save')}
                </Button>
              </div>
            </Field>
          </form>
        </Card>

        {/* Preferences */}
        <Card>
          <div className="stack">
            <h2 className="card-title">{t('profile.preferences')}</h2>

            <Field label={t('profile.language')}>
              <SegmentedControl<Locale>
                full
                ariaLabel={t('profile.language')}
                value={me.settings.locale}
                onChange={(locale) => void patchSettings({ locale })}
                options={[
                  { value: 'de', label: t('profile.langDe'), disabled: offline },
                  { value: 'en', label: t('profile.langEn'), disabled: offline },
                ]}
              />
            </Field>

            <Field label={t('profile.theme')}>
              <SegmentedControl<ThemeChoice>
                full
                ariaLabel={t('profile.theme')}
                value={me.settings.theme}
                onChange={(theme) => void patchSettings({ theme })}
                options={[
                  { value: 'system', label: t('profile.themeSystem'), disabled: offline },
                  { value: 'light', label: t('profile.themeLight'), disabled: offline },
                  { value: 'dark', label: t('profile.themeDark'), disabled: offline },
                ]}
              />
            </Field>

            <Field label={t('profile.inputMode')}>
              <SegmentedControl<'quick' | 'detailed'>
                full
                ariaLabel={t('profile.inputMode')}
                value={me.settings.inputMode}
                onChange={(inputMode) => void patchSettings({ inputMode })}
                options={[
                  { value: 'quick', label: t('profile.inputQuick'), disabled: offline },
                  { value: 'detailed', label: t('profile.inputDetailed'), disabled: offline },
                ]}
              />
            </Field>
          </div>
        </Card>

        {/* Preferred doubles */}
        <Card>
          <div className="stack">
            <div>
              <h2 className="card-title">{t('profile.preferredDoubles')}</h2>
              <p className="muted" style={{ fontSize: 'var(--text-xs)', marginTop: 2 }}>
                {t('profile.preferredDoublesHint')}
              </p>
            </div>

            {doubles.length > 0 ? (
              <div className="stack-sm">
                {doubles.map((seg, idx) => (
                  <div key={seg} className="selected-item">
                    <span className="tabular" style={{ fontWeight: 700 }}>
                      {idx + 1}. {formatDoubleLabel(seg)}
                    </span>
                    <div className="row" style={{ gap: 4 }}>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        aria-label={t('newMatch.moveUp')}
                        disabled={offline || idx === 0}
                        onClick={() => moveDouble(idx, -1)}
                      >
                        <IconArrowUp size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        aria-label={t('newMatch.moveDown')}
                        disabled={offline || idx === doubles.length - 1}
                        onClick={() => moveDouble(idx, 1)}
                      >
                        <IconArrowDown size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        aria-label={t('newMatch.remove')}
                        disabled={offline}
                        onClick={() => updateDoubles(doubles.filter((d) => d !== seg))}
                      >
                        <IconClose size={16} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {availableDoubles.length > 0 ? (
              <div className="row">
                <SelectInput
                  aria-label={t('profile.addDouble')}
                  value={addDoubleVal}
                  onChange={(e) => setAddDoubleVal(e.target.value)}
                  disabled={offline}
                >
                  <option value="">{t('profile.addDouble')}</option>
                  {availableDoubles.map((seg) => (
                    <option key={seg} value={seg}>
                      {formatDoubleLabel(seg)}
                    </option>
                  ))}
                </SelectInput>
                <Button
                  variant="secondary"
                  disabled={offline || !addDoubleVal}
                  onClick={() => {
                    const num = Number.parseInt(addDoubleVal, 10)
                    if (!Number.isInteger(num)) return
                    setAddDoubleVal('')
                    updateDoubles([...doubles, num])
                  }}
                >
                  {t('common.add')}
                </Button>
              </div>
            ) : null}
          </div>
        </Card>

        {/* Privacy & Participation */}
        <Card>
          <div className="stack">
            <h2 className="card-title">{t('profile.privacy')}</h2>

            <Field label={t('profile.consentMode')}>
              <SegmentedControl<ConsentMode>
                full
                ariaLabel={t('profile.consentMode')}
                value={me.settings.consentMode}
                onChange={(consentMode) => void patchSettings({ consentMode })}
                options={[
                  { value: 'auto', label: t('profile.consentAuto'), disabled: offline },
                  { value: 'confirm', label: t('profile.consentConfirm'), disabled: offline },
                ]}
              />
            </Field>

            <Field label={t('profile.statsVisibility')}>
              <SegmentedControl<'members' | 'private'>
                full
                ariaLabel={t('profile.statsVisibility')}
                value={me.settings.statsVisibility}
                onChange={(statsVisibility) => void patchSettings({ statsVisibility })}
                options={[
                  { value: 'members', label: t('profile.visibilityMembers'), disabled: offline },
                  { value: 'private', label: t('profile.visibilityPrivate'), disabled: offline },
                ]}
              />
            </Field>
          </div>
        </Card>

        {/* Security: Change Password */}
        <Card>
          <form className="stack" onSubmit={handlePasswordChange}>
            <h2 className="card-title">{t('profile.security')}</h2>
            <Field label={t('profile.currentPassword')} htmlFor="pw-current">
              <TextInput
                id="pw-current"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={offline || changingPw}
              />
            </Field>
            <Field label={t('profile.newPassword')} htmlFor="pw-new" hint={t('auth.passwordHint')}>
              <TextInput
                id="pw-new"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={offline || changingPw}
              />
            </Field>
            <Field label={t('profile.confirmPassword')} htmlFor="pw-confirm">
              <TextInput
                id="pw-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={offline || changingPw}
              />
            </Field>
            {pwError ? (
              <div className="notice notice-danger" role="alert">
                <span>{pwError}</span>
              </div>
            ) : null}
            <Button
              type="submit"
              variant="secondary"
              disabled={offline || changingPw || !currentPassword || !newPassword || !confirmPassword}
            >
              {t('profile.changePassword')}
            </Button>
          </form>
        </Card>

        {/* Data Export & Sign Out */}
        <Card>
          <div className="stack">
            <h2 className="card-title">{t('profile.export')}</h2>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <a
                href={api.exportUrl('json')}
                download
                className="btn btn-secondary"
                aria-disabled={offline}
                onClick={(e) => {
                  if (offline) e.preventDefault()
                }}
              >
                <IconDownload size={18} />
                {t('profile.exportJson')}
              </a>
              <a
                href={api.exportUrl('csv')}
                download
                className="btn btn-secondary"
                aria-disabled={offline}
                onClick={(e) => {
                  if (offline) e.preventDefault()
                }}
              >
                <IconDownload size={18} />
                {t('profile.exportCsv')}
              </a>
            </div>

            <hr style={{ border: 0, borderTop: '1px solid var(--border)', width: '100%', margin: 'var(--sp-2) 0' }} />

            <div className="row-between">
              <span className="muted" style={{ fontSize: 'var(--text-sm)' }}>
                {t('profile.version')}: <strong className="tabular">{__APP_VERSION__}</strong>
              </span>
              <Button variant="danger-soft" disabled={signingOut} onClick={requestSignOut}>
                {t('profile.signOut')}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Unsynced matches sign-out confirmation */}
      <Modal
        open={signOutWarnCount !== null}
        title={t('profile.signOutWarnTitle')}
        onClose={() => setSignOutWarnCount(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSignOutWarnCount(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={confirmSignOut}>
              {t('profile.signOutConfirm')}
            </Button>
          </>
        }
      >
        <p className="muted">
          {t('profile.signOutWarnDesc', { count: signOutWarnCount ?? 0 })}
        </p>
      </Modal>
    </div>
  )
}

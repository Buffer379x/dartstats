import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api } from '../api/endpoints'
import type { ConfirmVisits, ConsentMode, Locale, ThemeChoice, UserSettings } from '../api/types'
import { useMe, useSession } from '../app/session'
import { CallerToggle } from '../caller/CallerToggle'
import { errorText, formatDoubleLabel } from '../ui/format'
import { IconAdmin, IconArrowUp, IconChevronRight, IconClose, IconDownload, IconPlayers } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { Modal } from '../ui/Modal'
import { PageHeader } from '../ui/PageHeader'
import { Block, Button, Field, OfflineBanner, Section, SegmentedControl, SelectInput, Setting, TextInput } from '../ui/primitives'
import { applyTheme } from '../ui/theme'
import { useToast } from '../ui/Toast'
import { ChangeUsername } from './ChangeUsername'
import { ResetOwnDialog } from './PlayerData'
import './ProfileScreen.css'

const ALL_DOUBLES = [20, 16, 8, 18, 12, 10, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1, 25]

export function ProfileScreen() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const { state, setMe, unsyncedMatches, signOut } = useSession()
  const layout = useLayout()
  const toast = useToast()
  const queries = useQueryClient()
  const offline = state.status === 'ready' && state.offline

  const [name, setName] = useState(me.name)
  const [renaming, setRenaming] = useState(false)

  const [pwOpen, setPwOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changingPw, setChangingPw] = useState(false)
  const [pwError, setPwError] = useState<string | null>(null)

  const [signOutWarnCount, setSignOutWarnCount] = useState<number | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  // Choices show at once and are saved one after the other, so that a quick second one cannot undo the first.
  const [draft, setDraft] = useState<Partial<UserSettings>>({})
  const settings = { ...me.settings, ...draft }

  const patchSettings = (partial: Partial<UserSettings>) => {
    if (partial.theme) applyTheme(partial.theme)
    if (partial.locale) void i18n.changeLanguage(partial.locale)
    setDraft((prev) => ({ ...prev, ...partial }))
    save.mutate({ settings: partial })
  }

  const save = useMutation({
    mutationKey: ['settings'],
    scope: { id: 'settings' },
    mutationFn: (body: { name?: string; settings?: Partial<UserSettings> }) => api.updateMe(body),
    onSuccess: (updated) => {
      setMe(updated)
      toast.show(t('common.saved'), 'primary')
    },
    onError: (err, { settings: partial }) => {
      if (partial?.theme) applyTheme(me.settings.theme)
      if (partial?.locale) void i18n.changeLanguage(me.settings.locale)
      toast.show(errorText(err), 'danger')
    },
    onSettled: () => {
      if (queries.isMutating({ mutationKey: ['settings'] }) <= 1) setDraft({})
    },
  })

  // Waits for the choices before it. Every answer holds the whole account, so a late one would bring back what was replaced.
  const savingName = save.isPending && save.variables.name !== undefined
  const saveName = (e: FormEvent) => {
    e.preventDefault()
    const clean = name.trim()
    if (clean && clean !== me.name) save.mutate({ name: clean })
  }

  // Only while it is being typed.
  const [minutes, setMinutes] = useState<string | null>(null)
  const saveMinutes = (e?: { preventDefault: () => void }) => {
    e?.preventDefault()
    if (minutes === null) return
    setMinutes(null)
    const wanted = Number(minutes)
    if (!/^\d{1,4}$/.test(minutes) || wanted < 1 || wanted > 1440) toast.show(t('profile.minutesInvalid'), 'danger')
    else if (wanted !== (me.settings.lastSetupMinutes ?? 60)) patchSettings({ lastSetupMinutes: wanted })
  }

  const doubles = settings.preferredDoubles
  const availableDoubles = ALL_DOUBLES.filter((d) => !doubles.includes(d))

  const updateDoubles = (next: number[]) => {
    patchSettings({ preferredDoubles: next })
  }

  const moveUp = (index: number) => {
    const next = [...doubles]
    ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
    updateDoubles(next)
  }

  const closePassword = () => {
    setPwOpen(false)
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setPwError(null)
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
      closePassword()
      toast.show(t('profile.passwordChanged'), 'primary')
    } catch (err) {
      setPwError(errorText(err))
    } finally {
      setChangingPw(false)
    }
  }

  const [emptying, setEmptying] = useState(false)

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

  const option = <T extends string>(
    label: string,
    value: T,
    options: { value: T; label: string }[],
    onChange: (value: T) => void,
    hint?: string,
  ) => (
    <Setting label={label} hint={hint} wide>
      <SegmentedControl<T>
        full
        ariaLabel={label}
        value={value}
        onChange={onChange}
        options={options.map((o) => ({ ...o, disabled: offline }))}
      />
    </Setting>
  )

  return (
    <div className="page">
      <PageHeader title={t('profile.title')}>
        <Button disabled={signingOut} onClick={requestSignOut}>
          {t('profile.signOut')}
        </Button>
      </PageHeader>

      {offline ? <OfflineBanner /> : null}

      {/* On larger screens these are part of the navigation. */}
      {layout === 'phone' ? (
        <Block className="block-rows">
          <Link to="/players" className="nav-row">
            <IconPlayers size={22} />
            <span className="grow">{t('nav.players')}</span>
            <IconChevronRight size={18} />
          </Link>
          {me.role === 'admin' ? (
            <Link to="/admin" className="nav-row">
              <IconAdmin size={22} />
              <span className="grow">{t('nav.admin')}</span>
              <IconChevronRight size={18} />
            </Link>
          ) : null}
        </Block>
      ) : null}

      <div className="columns">
        <div className="profile-column">
          <Section title={t('profile.account')}>
            <Block className="block-rows">
              <Setting label={t('profile.displayName')} htmlFor="profile-name" wide>
                <form className="row" onSubmit={saveName}>
                  <TextInput id="profile-name" value={name} onChange={(e) => setName(e.target.value)} disabled={offline || savingName} />
                  {name.trim() && name.trim() !== me.name ? (
                    <Button type="submit" variant="primary" disabled={offline || savingName}>
                      {t('common.save')}
                    </Button>
                  ) : null}
                </form>
              </Setting>
              <button type="button" className="menu-row" disabled={offline} onClick={() => setRenaming(true)}>
                <span>{t('profile.username')}</span>
                <span className="muted truncate menu-row-value">{me.username}</span>
                <IconChevronRight size={18} />
              </button>
              <button type="button" className="menu-row" disabled={offline} onClick={() => setPwOpen(true)}>
                {t('profile.changePassword')}
                <IconChevronRight size={18} />
              </button>
            </Block>
          </Section>

          <Section title={t('profile.display')}>
            <Block className="block-rows">
              {option<ThemeChoice>(
                t('profile.theme'),
                settings.theme,
                [
                  { value: 'system', label: t('profile.themeSystem') },
                  { value: 'light', label: t('profile.themeLight') },
                  { value: 'dark', label: t('profile.themeDark') },
                ],
                (theme) => patchSettings({ theme }),
              )}
              {option<Locale>(
                t('profile.language'),
                settings.locale,
                [
                  { value: 'de', label: t('profile.langDe') },
                  { value: 'en', label: t('profile.langEn') },
                ],
                (locale) => patchSettings({ locale }),
              )}
            </Block>
          </Section>

          <Section title={t('profile.atTheBoard')}>
            <Block className="block-rows">
              {option<'quick' | 'detailed'>(
                t('profile.inputMode'),
                settings.inputMode,
                [
                  { value: 'detailed', label: t('match.detailedMode') },
                  { value: 'quick', label: t('match.quickMode') },
                ],
                (inputMode) => patchSettings({ inputMode }),
                t('profile.inputModeHint'),
              )}
              {option<ConfirmVisits>(
                t('profile.confirmVisits'),
                settings.confirmVisits ?? 'always',
                [
                  { value: 'off', label: t('profile.confirmOff') },
                  { value: 'remote', label: t('profile.confirmRemote') },
                  { value: 'always', label: t('profile.confirmAlways') },
                ],
                (confirmVisits) => patchSettings({ confirmVisits }),
                t('profile.confirmHint'),
              )}
              <Setting label={t('profile.lastSetup')} hint={t('profile.lastSetupHint')} htmlFor="profile-last-setup">
                <form className="row" onSubmit={saveMinutes}>
                  <TextInput
                    id="profile-last-setup"
                    className="profile-number"
                    inputMode="numeric"
                    maxLength={4}
                    value={minutes ?? settings.lastSetupMinutes ?? 60}
                    disabled={offline}
                    onChange={(e) => setMinutes(e.target.value)}
                    onBlur={saveMinutes}
                  />
                  <span className="muted">{t('profile.minutes')}</span>
                </form>
              </Setting>
              <CallerToggle id="profile-caller" />
              <Setting label={t('profile.preferredDoubles')} hint={t('profile.preferredDoublesHint')} wide>
                {availableDoubles.length > 0 ? (
                  <SelectInput
                    aria-label={t('profile.addDouble')}
                    value=""
                    onChange={(e) => updateDoubles([...doubles, Number(e.target.value)])}
                    disabled={offline}
                  >
                    <option value="" disabled>
                      {t('profile.addDouble')}
                    </option>
                    {availableDoubles.map((seg) => (
                      <option key={seg} value={seg}>
                        {formatDoubleLabel(seg)}
                      </option>
                    ))}
                  </SelectInput>
                ) : null}
              </Setting>
              {doubles.map((seg, idx) => (
                <div key={seg} className="double-choice">
                  <span className="strong grow">{`${idx + 1}. ${formatDoubleLabel(seg)}`}</span>
                  {idx > 0 ? (
                    <Button
                      variant="ghost"
                      iconOnly
                      aria-label={t('newMatch.moveUp', { name: formatDoubleLabel(seg) })}
                      disabled={offline}
                      onClick={() => moveUp(idx)}
                    >
                      <IconArrowUp size={20} />
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    iconOnly
                    aria-label={t('newMatch.remove', { name: formatDoubleLabel(seg) })}
                    disabled={offline}
                    onClick={() => updateDoubles(doubles.filter((d) => d !== seg))}
                  >
                    <IconClose size={20} />
                  </Button>
                </div>
              ))}
            </Block>
          </Section>
        </div>

        <div className="profile-column">
          <Section title={t('profile.own')}>
            <Block className="block-rows">
              <Link to="/achievements" className="nav-row">
                <span className="grow">{t('achievements.titleOwn')}</span>
                <IconChevronRight size={18} />
              </Link>
              <Link to="/equipment" className="nav-row">
                <span className="grow">{t('equipment.manage')}</span>
                <IconChevronRight size={18} />
              </Link>
            </Block>
          </Section>

          <Section title={t('profile.privacy')}>
            <Block className="block-rows">
              {option<ConsentMode>(
                t('profile.consentMode'),
                settings.consentMode,
                [
                  { value: 'auto', label: t('profile.consentAuto') },
                  { value: 'confirm', label: t('profile.consentConfirm') },
                ],
                (consentMode) => patchSettings({ consentMode }),
                t('profile.consentHint'),
              )}
              {option<'members' | 'private'>(
                t('profile.statsVisibility'),
                settings.statsVisibility,
                [
                  { value: 'members', label: t('profile.visibilityMembers') },
                  { value: 'private', label: t('profile.visibilityPrivate') },
                ],
                (statsVisibility) => patchSettings({ statsVisibility }),
                t('profile.visibilityHint'),
              )}
            </Block>
          </Section>

          <Section title={t('profile.export')}>
            <Block className="block-rows">
              {(['json', 'csv'] as const).map((format) => (
                <a
                  key={format}
                  href={api.exportUrl(format)}
                  download
                  className="nav-row"
                  aria-disabled={offline}
                  onClick={(e) => {
                    if (offline) e.preventDefault()
                  }}
                >
                  <span className="grow">{t(format === 'json' ? 'profile.exportJson' : 'profile.exportCsv')}</span>
                  <IconDownload size={20} />
                </a>
              ))}
              <button type="button" className="menu-row menu-row-danger" disabled={offline} onClick={() => setEmptying(true)}>
                {t('players.reset')}
              </button>
            </Block>
          </Section>

          <p className="small muted profile-version">{`DartStats ${__APP_VERSION__}`}</p>
        </div>
      </div>

      <Modal open={pwOpen} title={t('profile.changePassword')} onClose={closePassword}>
        <form className="stack" onSubmit={handlePasswordChange}>
          <Field label={t('profile.currentPassword')} htmlFor="pw-current">
            <TextInput
              id="pw-current"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={changingPw}
            />
          </Field>
          <Field label={t('profile.newPassword')} htmlFor="pw-new" hint={t('auth.passwordHint')}>
            <TextInput
              id="pw-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={changingPw}
            />
          </Field>
          <Field label={t('profile.confirmPassword')} htmlFor="pw-confirm" error={pwError}>
            <TextInput
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={changingPw}
            />
          </Field>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            full
            disabled={changingPw || !currentPassword || !newPassword || !confirmPassword}
          >
            {t('profile.changePassword')}
          </Button>
        </form>
      </Modal>

      <ChangeUsername open={renaming} onClose={() => setRenaming(false)} />
      <ResetOwnDialog open={emptying} playerId={me.playerId} onClose={() => setEmptying(false)} />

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

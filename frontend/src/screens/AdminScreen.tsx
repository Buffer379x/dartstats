import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Navigate, useSearchParams } from 'react-router'
import { api } from '../api/endpoints'
import type { AdminSettings, AdminUser, BackupInfo, CreatedLink, Role } from '../api/types'
import { usePlayers } from '../app/players'
import { lookForUpdate } from '../app/pwa'
import { useMe, useSession } from '../app/session'
import { installUpdate } from '../app/update'
import { errorText, fmtBytes, fmtDateTime, fmtDay, NULL_DISPLAY } from '../ui/format'
import { IconChevronRight, IconDownload, IconMore, IconSync, IconTrash, IconUndo } from '../ui/icons'
import { useLayout } from '../ui/layout'
import { LinkDialog } from '../ui/LinkDialog'
import { Modal } from '../ui/Modal'
import { ReleaseNotes } from '../ui/ReleaseNotes'
import { PageHeader } from '../ui/PageHeader'
import { usePasswordConfirm } from '../ui/PasswordConfirm'
import {
  Block,
  Button,
  ErrorState,
  Field,
  Figure,
  LoadingState,
  OfflineBanner,
  Section,
  SegmentedControl,
  SelectInput,
  Setting,
  Tag,
  TextInput,
  Toggle,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { ResetPlayerDialog } from './PlayerData'
import { takenAt } from '../app/restore'
import { RestoreDialog } from './RestoreDialog'
import { TestDataTab } from './TestDataTab'
import './AdminScreen.css'

const TABS = ['users', 'invitations', 'settings', 'backups', 'updates', 'test-data'] as const
type AdminTab = (typeof TABS)[number]

export function AdminScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const layout = useLayout()
  const [params, setParams] = useSearchParams()
  const offline = state.status === 'ready' && state.offline
  const phone = layout === 'phone'
  const chosen = TABS.find((tab) => tab === params.get('area'))
  // A phone starts with the list of areas, larger screens have room to show them above the first one.
  const tab = chosen ?? (phone ? null : 'users')

  if (me.role !== 'admin') return <Navigate to="/" replace />

  // The areas stand beside what they open as soon as there is room for both.
  const beside = layout === 'desktop'
  const label: Record<AdminTab, string> = {
    users: t('admin.tabUsers'),
    invitations: t('admin.tabInvitations'),
    settings: t('admin.tabSettings'),
    backups: t('admin.tabBackups'),
    updates: t('admin.tabUpdates'),
    'test-data': t('admin.tabTestData'),
  }

  return (
    <div className="page">
      <PageHeader title={phone && tab ? label[tab] : t('admin.title')} back={phone ? (tab ? '/admin' : '/profile') : undefined} />

      {offline ? <OfflineBanner /> : null}

      {phone || beside ? null : (
        <SegmentedControl<AdminTab>
          scroll
          ariaLabel={t('admin.title')}
          value={tab ?? 'users'}
          onChange={(area) => setParams({ area }, { replace: true })}
          options={TABS.map((value) => ({ value, label: label[value] }))}
        />
      )}

      {offline ? null : tab === null ? (
        <Block className="block-rows">
          {TABS.map((area) => (
            <button key={area} type="button" className="menu-row" onClick={() => setParams({ area })}>
              {label[area]}
              <IconChevronRight size={18} />
            </button>
          ))}
        </Block>
      ) : (
        <div className={beside ? 'admin-beside' : ''}>
          {beside ? (
            <div className="admin-nav" role="group" aria-label={t('admin.title')}>
              {TABS.map((area) => (
                <button key={area} type="button" aria-pressed={area === tab} onClick={() => setParams({ area }, { replace: true })}>
                  {label[area]}
                </button>
              ))}
            </div>
          ) : null}
          <div className="admin-area">
          {tab === 'users' ? (
            <UsersTab />
          ) : tab === 'invitations' ? (
            <InvitationsTab />
          ) : tab === 'settings' ? (
            <SettingsTab />
          ) : tab === 'backups' ? (
            <BackupsTab />
          ) : tab === 'test-data' ? (
            <TestDataTab />
          ) : (
            <UpdatesTab />
          )}
          </div>
        </div>
      )}
    </div>
  )
}

function UsersTab() {
  const { t } = useTranslation()
  const me = useMe()
  const toast = useToast()
  const queries = useQueryClient()
  const { withPasswordConfirm } = usePasswordConfirm()

  const [openUser, setOpenUser] = useState<number | null>(null)
  const [resetModal, setResetModal] = useState<{ link: CreatedLink; name: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null)
  const [emptying, setEmptying] = useState<{ id: string; name: string } | null>(null)
  const playersQuery = usePlayers()

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: () => api.admin.users(),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: number; body: { role?: Role; active?: boolean } }) =>
      withPasswordConfirm(() => api.admin.updateUser(id, body)),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['admin', 'users'] })
      toast.show(t('common.saved'), 'primary')
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const resetMutation = useMutation({
    mutationFn: (user: AdminUser) => withPasswordConfirm(() => api.admin.resetLink(user.id)),
    onSuccess: (link, user) => setResetModal({ link, name: user.name }),
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => withPasswordConfirm(() => api.admin.deleteUser(id)),
    onSuccess: () => {
      setDeleteTarget(null)
      void queries.invalidateQueries({ queryKey: ['admin', 'users'] })
      void queries.invalidateQueries({ queryKey: ['players'] })
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  if (usersQuery.isLoading) return <LoadingState />
  if (usersQuery.isError) {
    return <ErrorState message={errorText(usersQuery.error)} onRetry={() => void usersQuery.refetch()} />
  }

  const users = usersQuery.data ?? []

  const user = users.find((u) => u.id === openUser) ?? null
  const profile = playersQuery.data?.find((p) => p.userId === openUser && openUser !== null)
  // One at a time, so that a link never ends up with the wrong person.
  const busy = updateMutation.isPending || resetMutation.isPending || deleteMutation.isPending
  const act = (action: () => void) => {
    setOpenUser(null)
    action()
  }

  return (
    <>
      <Section title={t('admin.tabUsers')} aside={<span className="small muted">{users.length}</span>}>
        <Block className="block-rows">
          {users.map((u) => (
            <button key={u.id} type="button" className="menu-row" onClick={() => setOpenUser(u.id)}>
              <span className="grow">
                <span className="strong">{u.name}</span>
                <span className="small muted admin-sub">
                  {u.username}, {u.lastLoginAt ? t('admin.seen', { date: fmtDay(u.lastLoginAt) }) : t('admin.neverSeen')}
                </span>
              </span>
              {u.role === 'admin' ? <Tag>{t('common.admin')}</Tag> : null}
              {u.active ? null : <Tag tone="danger">{t('admin.inactive')}</Tag>}
              <IconMore size={20} />
            </button>
          ))}
        </Block>
      </Section>

      <Modal open={user !== null} title={user?.name ?? ''} onClose={() => setOpenUser(null)}>
        {user ? (
          <Block className="block-rows">
            {user.active ? (
              <button type="button" className="menu-row" disabled={busy} onClick={() => act(() => resetMutation.mutate(user))}>
                {t('admin.resetLink')}
              </button>
            ) : null}
            <button
              type="button"
              className="menu-row"
              disabled={busy}
              onClick={() =>
                act(() => updateMutation.mutate({ id: user.id, body: { role: user.role === 'admin' ? 'user' : 'admin' } }))
              }
            >
              {user.role === 'admin' ? t('admin.makeUser') : t('admin.makeAdmin')}
            </button>
            {/* The own ones are emptied in the profile, with the password. */}
            {profile && user.id !== me.id ? (
              <button type="button" className="menu-row menu-row-danger" disabled={busy} onClick={() => act(() => setEmptying(profile))}>
                {t('players.reset')}
              </button>
            ) : null}
            {user.id !== me.id ? (
              <>
                <button
                  type="button"
                  className="menu-row"
                  disabled={busy}
                  onClick={() => act(() => updateMutation.mutate({ id: user.id, body: { active: !user.active } }))}
                >
                  {user.active ? t('admin.deactivate') : t('admin.activate')}
                </button>
                <button type="button" className="menu-row menu-row-danger" disabled={busy} onClick={() => act(() => setDeleteTarget(user))}>
                  {t('common.delete')}
                </button>
              </>
            ) : null}
          </Block>
        ) : null}
      </Modal>

      <ResetPlayerDialog player={emptying} onClose={() => setEmptying(null)} />

      <LinkDialog
        link={resetModal?.link ?? null}
        title={t('admin.resetLinkTitle', { name: resetModal?.name })}
        description={t('admin.resetLinkDesc')}
        onClose={() => setResetModal(null)}
      />

      <Modal
        open={deleteTarget !== null}
        title={t('admin.deleteUserTitle')}
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id)
              }}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="muted">{t('admin.deleteUserDesc', { name: deleteTarget?.name ?? '' })}</p>
      </Modal>
    </>
  )
}

function InvitationsTab() {
  const { t } = useTranslation()
  const toast = useToast()
  const queries = useQueryClient()
  const playersQuery = usePlayers()

  const [role, setRole] = useState<Role>('user')
  const [guestId, setGuestId] = useState('')
  const [days, setDays] = useState('7')
  const { withPasswordConfirm } = usePasswordConfirm()
  const [created, setCreated] = useState<CreatedLink | null>(null)

  const listQuery = useQuery({
    queryKey: ['invitations'],
    queryFn: () => api.invitations(),
  })
  const nowMs = listQuery.dataUpdatedAt || 0

  const createMutation = useMutation({
    mutationFn: () =>
      withPasswordConfirm(() =>
        api.createInvitation({
          role,
          guestPlayerId: guestId || null,
          expiresInDays: Math.min(365, Math.max(1, Number.parseInt(days, 10) || 7)),
        }),
      ),
    onSuccess: (link) => {
      setCreated(link)
      setGuestId('')
      void queries.invalidateQueries({ queryKey: ['invitations'] })
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteInvitation(id),
    onSuccess: () => void queries.invalidateQueries({ queryKey: ['invitations'] }),
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const guests = (playersQuery.data ?? []).filter((p) => p.type === 'guest' && !p.archived)

  return (
    <div className="columns">
      <Section title={t('admin.newInvitation')}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate()
          }}
        >
          <Field label={t('admin.inviteRole')} htmlFor="inv-role">
            <SelectInput id="inv-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="user">{t('common.member')}</option>
              <option value="admin">{t('common.admin')}</option>
            </SelectInput>
          </Field>
          <Field label={t('admin.inviteGuest')} htmlFor="inv-guest">
            <SelectInput id="inv-guest" value={guestId} onChange={(e) => setGuestId(e.target.value)}>
              <option value="">{t('admin.inviteNoGuest')}</option>
              {guests.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('admin.inviteDays')} htmlFor="inv-days">
            <TextInput id="inv-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" size="lg" disabled={createMutation.isPending}>
            {t('admin.createInvitation')}
          </Button>
        </form>
      </Section>

      <Section title={t('admin.tabInvitations')}>
        {listQuery.isLoading ? (
          <LoadingState />
        ) : listQuery.isError ? (
          <ErrorState message={errorText(listQuery.error)} onRetry={() => void listQuery.refetch()} />
        ) : (listQuery.data ?? []).length === 0 ? (
          <p className="muted">{t('admin.emptyInvitations')}</p>
        ) : (
          <Block className="block-rows">
            {(listQuery.data ?? []).map((inv) => {
              const expired = !inv.usedAt && nowMs > 0 && new Date(inv.expiresAt).getTime() < nowMs
              return (
                <div key={inv.id} className="option-row">
                  <span className="grow">
                    {inv.role === 'admin' ? t('common.admin') : t('common.member')}
                    {inv.guest ? `, ${inv.guest.name}` : ''}
                    <span className="small muted admin-sub">
                      {inv.usedAt
                        ? t('admin.inviteUsed', { date: fmtDay(inv.usedAt) })
                        : expired
                          ? t('admin.inviteExpired', { date: fmtDay(inv.expiresAt) })
                          : t('auth.linkExpires', { date: fmtDateTime(inv.expiresAt) })}
                    </span>
                  </span>
                  {inv.usedAt ? null : (
                    <Button
                      variant="danger-soft"
                      size="sm"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(inv.id)}
                    >
                      {t('admin.revoke')}
                    </Button>
                  )}
                </div>
              )
            })}
          </Block>
        )}
      </Section>

      <LinkDialog
        link={created}
        title={t('players.inviteCreatedTitle')}
        description={t('players.inviteCreatedDesc')}
        onClose={() => setCreated(null)}
      />
    </div>
  )
}

function SettingsTab() {
  const { t } = useTranslation()
  const toast = useToast()
  const queries = useQueryClient()

  const query = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: () => api.admin.settings(),
  })

  if (query.isLoading) return <LoadingState />
  if (query.isError) return <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
  if (!query.data) return null

  return (
    <AdminSettingsForm
      saved={query.data}
      onSaved={(next) => {
        queries.setQueryData(['admin', 'settings'], next)
        toast.show(t('common.saved'), 'primary')
      }}
    />
  )
}

/** Every change is saved at once, as in the profile. */
function AdminSettingsForm({ saved, onSaved }: { saved: AdminSettings; onSaved: (next: AdminSettings) => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  // Only while it is being typed. Otherwise the field shows what is saved, also by somebody else.
  const [days, setDays] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: (part: Partial<AdminSettings>) => api.admin.saveSettings(part),
    onSuccess: onSaved,
    onError: (err) => toast.show(errorText(err), 'danger'),
  })
  // What was chosen shows while it is on its way.
  const form = { ...saved, ...(save.isPending ? save.variables : {}) }
  const saveDays = () => {
    if (days === null) return
    setDays(null)
    const wanted = Number(days)
    if (!/^\d{1,4}$/.test(days) || wanted < 1 || wanted > 3650) toast.show(t('admin.backupKeepDaysInvalid'), 'danger')
    else if (wanted !== saved.backupKeepDays) save.mutate({ backupKeepDays: wanted })
  }

  return (
    <>
      <Section title={t('admin.tabInvitations')}>
        <Block className="block-rows">
          <Toggle
            id="set-inv-enabled"
            label={t('admin.invitationsEnabled')}
            hint={t('admin.invitationsEnabledHint')}
            checked={form.invitationsEnabled}
            disabled={save.isPending}
            onChange={(invitationsEnabled) => save.mutate({ invitationsEnabled })}
          />
          <Toggle
            id="set-members-invite"
            label={t('admin.membersMayInvite')}
            hint={t('admin.membersMayInviteHint')}
            checked={form.membersMayInvite}
            disabled={save.isPending}
            onChange={(membersMayInvite) => save.mutate({ membersMayInvite })}
          />
        </Block>
      </Section>
      <Section title={t('admin.tabBackups')}>
        <Block className="block-rows">
          <Toggle
            id="set-auto-backup"
            label={t('admin.automaticBackups')}
            hint={t('admin.automaticBackupsHint')}
            checked={form.automaticBackups}
            disabled={save.isPending}
            onChange={(automaticBackups) => save.mutate({ automaticBackups })}
          />
          <Setting label={t('admin.backupKeepDays')} hint={t('admin.backupKeepDaysHint')} htmlFor="set-keep-days">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                saveDays()
              }}
            >
              <TextInput
                id="set-keep-days"
                className="admin-number"
                inputMode="numeric"
                maxLength={4}
                value={days ?? form.backupKeepDays}
                disabled={save.isPending}
                onChange={(e) => setDays(e.target.value)}
                onBlur={saveDays}
              />
            </form>
          </Setting>
        </Block>
      </Section>
    </>
  )
}

function BackupsTab() {
  const { t } = useTranslation()
  const toast = useToast()
  const queries = useQueryClient()
  const { withPasswordConfirm, downloadProtected } = usePasswordConfirm()
  const [deleteTarget, setDeleteTarget] = useState<BackupInfo | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [restoring, setRestoring] = useState<{ backup: BackupInfo; file: string } | null>(null)

  const backupsQuery = useQuery({
    queryKey: ['admin', 'backups'],
    queryFn: () => api.admin.backups(),
  })

  const lastQuery = useQuery({
    queryKey: ['admin', 'restore'],
    queryFn: async () => (await api.admin.lastRestore()) ?? null,
  })
  const last = lastQuery.data

  const codeMutation = useMutation({
    mutationFn: (_: BackupInfo) => withPasswordConfirm(() => api.admin.restoreCode()),
    onSuccess: ({ file }, backup) => setRestoring({ backup, file }),
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const createMutation = useMutation({
    mutationFn: () => api.admin.createBackup(),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['admin', 'backups'] })
      toast.show(t('common.saved'), 'primary')
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const deleteMutation = useMutation({
    mutationFn: (name: string) => withPasswordConfirm(() => api.admin.deleteBackup(name)),
    onSuccess: () => {
      setDeleteTarget(null)
      void queries.invalidateQueries({ queryKey: ['admin', 'backups'] })
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const reasonLabel = (reason: BackupInfo['reason']) => {
    if (reason === 'manual') return t('admin.backupReasonManual')
    if (reason === 'scheduled') return t('admin.backupReasonScheduled')
    if (reason === 'pre-update') return t('admin.backupReasonPreUpdate')
    if (reason === 'pre-reset') return t('admin.backupReasonPreReset')
    return t('admin.backupReasonPreRestore')
  }

  const handleDownload = async (name: string) => {
    setDownloading(name)
    try {
      await downloadProtected(api.admin.backupUrl(name), name)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setDownloading(null)
    }
  }

  return (
    <Section
      title={t('admin.tabBackups')}
      aside={
        <Button variant="primary" disabled={createMutation.isPending} onClick={() => createMutation.mutate()}>
          {createMutation.isPending ? t('admin.creatingBackup') : t('admin.createBackup')}
        </Button>
      }
    >
      {last ? (
        <p className={last.result === 'restored' ? 'small muted' : 'small'}>
          {t(`restore.${last.result}`, { backup: takenAt(last.name), date: fmtDateTime(last.at) })}
        </p>
      ) : null}

      {backupsQuery.isLoading ? (
        <LoadingState />
      ) : backupsQuery.isError ? (
        <ErrorState message={errorText(backupsQuery.error)} onRetry={() => void backupsQuery.refetch()} />
      ) : (backupsQuery.data ?? []).length === 0 ? (
        <p className="muted">{t('admin.emptyBackups')}</p>
      ) : (
        <Block className="block-rows">
          {(backupsQuery.data ?? []).map((b) => (
            <div key={b.name} className="backup-row">
              <span className="grow">
                <span className="strong">{fmtDateTime(b.createdAt)}</span>
                <span className="small muted admin-sub">
                  {[reasonLabel(b.reason), t('admin.versionOf', { version: b.version }), fmtBytes(b.size)].join(', ')}
                </span>
              </span>
              <Button
                variant="ghost"
                iconOnly
                aria-label={t('restore.action', { name: b.name })}
                disabled={codeMutation.isPending}
                onClick={() => codeMutation.mutate(b)}
              >
                <IconUndo size={22} />
              </Button>
              <Button
                variant="ghost"
                iconOnly
                aria-label={t('admin.downloadBackup', { name: b.name })}
                disabled={downloading === b.name}
                onClick={() => void handleDownload(b.name)}
              >
                <IconDownload size={22} />
              </Button>
              <Button variant="ghost" iconOnly aria-label={t('admin.deleteBackup', { name: b.name })} onClick={() => setDeleteTarget(b)}>
                <IconTrash size={22} />
              </Button>
            </div>
          ))}
        </Block>
      )}

      {restoring ? <RestoreDialog {...restoring} onClose={() => setRestoring(null)} /> : null}
      <Modal
        open={deleteTarget !== null}
        title={t('admin.deleteBackupTitle')}
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget.name)
              }}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="muted">{t('admin.deleteBackupDesc', { name: deleteTarget?.name ?? '' })}</p>
      </Modal>
    </Section>
  )
}

function UpdatesTab() {
  const { t } = useTranslation()
  const toast = useToast()
  const queries = useQueryClient()
  const { withPasswordConfirm } = usePasswordConfirm()

  const query = useQuery({
    queryKey: ['admin', 'updates'],
    queryFn: () => api.admin.updates(),
  })

  const checkMutation = useMutation({
    mutationFn: () => api.admin.checkUpdates(),
    onSuccess: (data) => {
      queries.setQueryData(['admin', 'updates'], data)
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const [returning, setReturning] = useState(false)
  const installMutation = useMutation({
    mutationFn: ({ version, back }: { version: string; back: boolean }) =>
      installUpdate(version, (v) => withPasswordConfirm(() => (back ? api.admin.rollback(v) : api.admin.installUpdate(v)))),
    onSuccess: (result, { version, back }) => {
      void queries.invalidateQueries({ queryKey: ['admin'] })
      if (result === 'done') {
        lookForUpdate()
        toast.show(back ? t('admin.returnDone', { version }) : t('admin.installDone'), 'primary')
      } else if (result === 'failed') {
        toast.show(t(back ? 'admin.returnFailed' : 'admin.installFailed'), 'danger')
      } else {
        toast.show(t('admin.installUnclear'), 'danger')
      }
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  if (query.isLoading) return <LoadingState />
  // While the server switches it answers with errors. That is not worth a message.
  if (query.isError && !installMutation.isPending) {
    return <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
  }
  const data = query.data
  if (!data) return null
  const installable = data.canInstall && data.state === 'outdated' && data.latest !== null

  const { installed, latest, previous } = data
  const headline =
    data.state === 'current'
      ? t('admin.updateCurrent')
      : data.state === 'outdated'
        ? t('admin.updateOutdated', { version: latest?.version })
        : data.reason === 'not_configured'
          ? t('admin.reasonNotConfigured')
          : data.reason
            ? t('admin.reasonUnreachable')
            : t('admin.updateUnknown')

  return (
    <>
      <Section title={t('admin.version')}>
        <div className="versions">
          <Figure size="lg" label={t('admin.installedVersion')} value={installed.version} />
          {data.state === 'outdated' && latest ? (
            <Figure size="lg" label={t('admin.latestVersion')} value={latest.version} />
          ) : null}
        </div>
        <p role="status">{installMutation.isPending ? t('admin.installingHint') : headline}</p>

        {installable ? (
          <>
            <Button
              variant="primary"
              size="lg"
              disabled={installMutation.isPending}
              onClick={() => installMutation.mutate({ version: latest?.version ?? '', back: false })}
            >
              {installMutation.isPending && !installMutation.variables.back ? t('admin.installing') : t('admin.installUpdate', { version: latest?.version })}
            </Button>
            {installMutation.isPending ? null : <p className="small muted">{t('admin.installHint')}</p>}
          </>
        ) : null}

        <Block className="block-rows">
          <button
            type="button"
            className="menu-row"
            disabled={checkMutation.isPending || installMutation.isPending}
            onClick={() => checkMutation.mutate()}
          >
            <span>
              {checkMutation.isPending ? t('admin.checking') : t('admin.checkNow')}
              {data.checkedAt ? (
                <span className="small muted admin-sub">{t('admin.checkedAt', { date: fmtDateTime(data.checkedAt) })}</span>
              ) : null}
            </span>
            <IconSync size={20} />
          </button>
          {previous ? (
            <button type="button" className="menu-row" disabled={installMutation.isPending} onClick={() => setReturning(true)}>
              <span>{t('admin.returnTo', { version: previous })}</span>
              <IconUndo size={20} />
            </button>
          ) : null}
          {latest?.url ? (
            <a href={latest.url} target="_blank" rel="noopener noreferrer" className="nav-row">
              <span className="grow">{t('admin.openRelease')}</span>
              <IconChevronRight size={18} />
            </a>
          ) : null}
          {data.workflowUrl && !data.canInstall ? (
            <a href={data.workflowRun?.url ?? data.workflowUrl} target="_blank" rel="noopener noreferrer" className="nav-row">
              <span className="grow">
                {t('admin.openWorkflow')}
                {data.workflowRun ? (
                  <span className="small muted admin-sub">
                    {t('admin.lastWorkflowRun', {
                      result: data.workflowRun.conclusion ?? data.workflowRun.status,
                      date: fmtDateTime(data.workflowRun.at),
                    })}
                  </span>
                ) : null}
              </span>
              <IconChevronRight size={18} />
            </a>
          ) : null}
        </Block>
        {installed.commit || installed.builtAt ? (
          <p className="small muted">
            {t('admin.build', { commit: installed.commit ?? NULL_DISPLAY, date: fmtDateTime(installed.builtAt) })}
          </p>
        ) : null}
      </Section>

      <Modal
        open={returning && Boolean(previous)}
        title={t('admin.returnTitle', { version: previous })}
        onClose={() => setReturning(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setReturning(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setReturning(false)
                if (previous) installMutation.mutate({ version: previous, back: true })
              }}
            >
              {t('admin.returnNow')}
            </Button>
          </>
        }
      >
        <p>{t('admin.returnHint')}</p>
        <p className="muted">{t('admin.returnLimits', { version: installed.version })}</p>
      </Modal>

        {latest?.notes ? (
          <Section title={t('admin.releaseNotes', { version: latest.version })}>
            <ReleaseNotes text={latest.notes} />
          </Section>
        ) : null}

        <Section title={t('admin.deployments')}>
          {data.deployments.length === 0 ? (
            <p className="muted">{t('admin.emptyDeployments')}</p>
          ) : (
            <Block className="block-rows">
              {data.deployments.map((d, idx) => (
                <div key={`${d.at}-${idx}`} className="option-row">
                  <span className="grow">
                    <span className="strong">{d.version}</span>
                    {d.action === 'deploy' ? null : `, ${t('admin.actionRollback')}`}
                    <span className="small muted admin-sub">
                      {fmtDateTime(d.at)}
                      {d.previous ? `, ${t('admin.previously', { version: d.previous })}` : ''}
                    </span>
                    {d.message ? <span className="small muted admin-sub">{d.message}</span> : null}
                  </span>
                  <Tag tone={d.status === 'success' ? 'neutral' : 'danger'}>
                    {d.status === 'success' ? t('admin.statusSuccess') : t('admin.statusFailed')}
                  </Tag>
                </div>
              ))}
            </Block>
          )}
        </Section>
    </>
  )
}

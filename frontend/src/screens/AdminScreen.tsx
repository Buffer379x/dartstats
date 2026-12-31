import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Navigate } from 'react-router'
import { api } from '../api/endpoints'
import type { AdminSettings, AdminUser, BackupInfo, CreatedLink, Role } from '../api/types'
import { usePlayers } from '../app/players'
import { lookForUpdate } from '../app/pwa'
import { useMe, useSession } from '../app/session'
import { installUpdate } from '../app/update'
import { errorText, fmtBytes, fmtDateTime, NULL_DISPLAY } from '../ui/format'
import { IconCopy, IconDownload, IconSync, IconTrash } from '../ui/icons'
import { Modal } from '../ui/Modal'
import { usePasswordConfirm } from '../ui/PasswordConfirm'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  OfflineBanner,
  SegmentedControl,
  SelectInput,
  TextInput,
  Toggle,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'

type AdminTab = 'users' | 'invitations' | 'settings' | 'backups' | 'updates'

export function AdminScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const offline = state.status === 'ready' && state.offline
  const [tab, setTab] = useState<AdminTab>('users')

  if (me.role !== 'admin') return <Navigate to="/" replace />

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">{t('admin.title')}</h1>
      </div>

      {offline ? <OfflineBanner /> : null}

      <SegmentedControl<AdminTab>
        wrap
        ariaLabel={t('admin.title')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'users', label: t('admin.tabUsers') },
          { value: 'invitations', label: t('admin.tabInvitations') },
          { value: 'settings', label: t('admin.tabSettings') },
          { value: 'backups', label: t('admin.tabBackups') },
          { value: 'updates', label: t('admin.tabUpdates') },
        ]}
      />

      {offline ? null : tab === 'users' ? (
        <UsersTab />
      ) : tab === 'invitations' ? (
        <InvitationsTab />
      ) : tab === 'settings' ? (
        <SettingsTab />
      ) : tab === 'backups' ? (
        <BackupsTab />
      ) : (
        <UpdatesTab />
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

  const [resetModal, setResetModal] = useState<CreatedLink | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null)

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
    mutationFn: (id: number) => withPasswordConfirm(() => api.admin.resetLink(id)),
    onSuccess: (link) => setResetModal(link),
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

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast.show(t('common.copied'), 'primary')
    } catch {
      toast.show(url)
    }
  }

  if (usersQuery.isLoading) return <LoadingState />
  if (usersQuery.isError) {
    return <ErrorState message={errorText(usersQuery.error)} onRetry={() => void usersQuery.refetch()} />
  }

  const users = usersQuery.data ?? []

  return (
    <>
      <Card className="card-list">
        {users.map((u) => (
          <div key={u.id} className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 'var(--sp-2)' }}>
            <div className="row-between" style={{ flexWrap: 'wrap' }}>
              <div className="row" style={{ gap: 8 }}>
                <span style={{ fontWeight: 700 }}>{u.name}</span>
                <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                  @{u.username}
                </span>
                <Badge tone={u.role === 'admin' ? 'primary' : 'neutral'}>
                  {u.role === 'admin' ? t('common.admin') : t('common.member')}
                </Badge>
                <Badge tone={u.active ? 'accent' : 'danger'}>
                  {u.active ? t('admin.active') : t('admin.inactive')}
                </Badge>
              </div>
              <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {t('admin.lastLogin')}: {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : t('admin.neverLoggedIn')}
              </span>
            </div>

            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <Button
                variant="secondary"
                size="sm"
                disabled={updateMutation.isPending}
                onClick={() =>
                  updateMutation.mutate({ id: u.id, body: { role: u.role === 'admin' ? 'user' : 'admin' } })
                }
              >
                {u.role === 'admin' ? t('admin.makeUser') : t('admin.makeAdmin')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={updateMutation.isPending || u.id === me.id}
                onClick={() => updateMutation.mutate({ id: u.id, body: { active: !u.active } })}
              >
                {u.active ? t('admin.deactivate') : t('admin.activate')}
              </Button>
              {u.active ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={resetMutation.isPending}
                  onClick={() => resetMutation.mutate(u.id)}
                >
                  {t('admin.resetLink')}
                </Button>
              ) : null}
              {u.id !== me.id ? (
                <Button variant="danger-soft" size="sm" onClick={() => setDeleteTarget(u)}>
                  <IconTrash size={15} />
                  {t('common.delete')}
                </Button>
              ) : null}
            </div>
          </div>
        ))}
      </Card>

      <Modal
        open={resetModal !== null}
        title={t('admin.resetLinkTitle')}
        onClose={() => setResetModal(null)}
        footer={
          <Button variant="primary" onClick={() => setResetModal(null)}>
            {t('common.close')}
          </Button>
        }
      >
        {resetModal ? (
          <div className="stack">
            <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
              {t('admin.resetLinkDesc')}
            </p>
            <TextInput readOnly value={resetModal.url} onFocus={(e) => e.currentTarget.select()} />
            <div className="row-between">
              <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {t('auth.linkExpires', { date: fmtDateTime(resetModal.expiresAt) })}
              </span>
              <Button variant="secondary" size="sm" onClick={() => copy(resetModal.url)}>
                <IconCopy size={16} />
                {t('common.copy')}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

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

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast.show(t('common.copied'), 'primary')
    } catch {
      toast.show(url)
    }
  }

  return (
    <div className="stack">
      <Card>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate()
          }}
        >
          <h2 className="card-title">{t('admin.createInvitation')}</h2>
          <div className="stats-filter-row">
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
              <TextInput
                id="inv-days"
                type="number"
                min={1}
                max={365}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </Field>
          </div>
          <div>
            <Button type="submit" variant="primary" disabled={createMutation.isPending}>
              {t('admin.createInvitation')}
            </Button>
          </div>
        </form>
      </Card>

      {listQuery.isLoading ? (
        <LoadingState />
      ) : listQuery.isError ? (
        <ErrorState message={errorText(listQuery.error)} onRetry={() => void listQuery.refetch()} />
      ) : (listQuery.data ?? []).length === 0 ? (
        <Card>
          <EmptyState title={t('admin.tabInvitations')} description={t('admin.emptyInvitations')} />
        </Card>
      ) : (
        <Card className="card-list">
          {(listQuery.data ?? []).map((inv) => {
            const expired = !inv.usedAt && nowMs > 0 && new Date(inv.expiresAt).getTime() < nowMs
            const statusTone = inv.usedAt ? 'neutral' : expired ? 'danger' : 'primary'
            const statusLabel = inv.usedAt
              ? t('admin.inviteStatusUsed')
              : expired
                ? t('admin.inviteStatusExpired')
                : t('admin.inviteStatusOpen')
            return (
              <div key={inv.id} className="list-row" style={{ flexWrap: 'wrap' }}>
                <div className="stack-sm" style={{ gap: 2 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <Badge tone={inv.role === 'admin' ? 'primary' : 'neutral'}>
                      {inv.role === 'admin' ? t('common.admin') : t('common.member')}
                    </Badge>
                    <Badge tone={statusTone}>{statusLabel}</Badge>
                    {inv.guest ? <span style={{ fontWeight: 600 }}>{inv.guest.name}</span> : null}
                  </div>
                  <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                    {t('admin.createdAt')}: {fmtDateTime(inv.createdAt)} ·{' '}
                    {t('auth.linkExpires', { date: fmtDateTime(inv.expiresAt) })}
                  </span>
                </div>
                {!inv.usedAt ? (
                  <Button
                    variant="danger-soft"
                    size="sm"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(inv.id)}
                  >
                    {t('admin.revoke')}
                  </Button>
                ) : null}
              </div>
            )
          })}
        </Card>
      )}

      <Modal
        open={created !== null}
        title={t('players.inviteCreatedTitle')}
        onClose={() => setCreated(null)}
        footer={
          <Button variant="primary" onClick={() => setCreated(null)}>
            {t('common.close')}
          </Button>
        }
      >
        {created ? (
          <div className="stack">
            <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
              {t('players.inviteCreatedDesc')}
            </p>
            <TextInput readOnly value={created.url} onFocus={(e) => e.currentTarget.select()} />
            <div className="row-between">
              <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {t('auth.linkExpires', { date: fmtDateTime(created.expiresAt) })}
              </span>
              <Button variant="secondary" size="sm" onClick={() => copy(created.url)}>
                <IconCopy size={16} />
                {t('common.copy')}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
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
      initial={query.data}
      onSaved={(next) => {
        queries.setQueryData(['admin', 'settings'], next)
        toast.show(t('common.saved'), 'primary')
      }}
    />
  )
}

function AdminSettingsForm({
  initial,
  onSaved,
}: {
  initial: AdminSettings
  onSaved: (next: AdminSettings) => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [form, setForm] = useState<AdminSettings>(initial)
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const saved = await api.admin.saveSettings({
        ...form,
        backupKeepDays: Math.min(3650, Math.max(1, Math.round(form.backupKeepDays))),
      })
      onSaved(saved)
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <form className="stack" onSubmit={submit} style={{ maxWidth: 480 }}>
        <Toggle
          id="set-inv-enabled"
          label={t('admin.invitationsEnabled')}
          checked={form.invitationsEnabled}
          onChange={(v) => setForm((f) => ({ ...f, invitationsEnabled: v }))}
        />
        <Toggle
          id="set-members-invite"
          label={t('admin.membersMayInvite')}
          checked={form.membersMayInvite}
          onChange={(v) => setForm((f) => ({ ...f, membersMayInvite: v }))}
        />
        <Toggle
          id="set-auto-backup"
          label={t('admin.automaticBackups')}
          checked={form.automaticBackups}
          onChange={(v) => setForm((f) => ({ ...f, automaticBackups: v }))}
        />
        <Field label={t('admin.backupKeepDays')} htmlFor="set-keep-days">
          <TextInput
            id="set-keep-days"
            type="number"
            min={1}
            max={3650}
            value={form.backupKeepDays}
            onChange={(e) =>
              setForm((f) => ({ ...f, backupKeepDays: Number.parseInt(e.target.value, 10) || 1 }))
            }
          />
        </Field>
        <div>
          <Button type="submit" variant="primary" disabled={saving}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function BackupsTab() {
  const { t } = useTranslation()
  const toast = useToast()
  const queries = useQueryClient()
  const { withPasswordConfirm, downloadProtected } = usePasswordConfirm()
  const [deleteTarget, setDeleteTarget] = useState<BackupInfo | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)

  const backupsQuery = useQuery({
    queryKey: ['admin', 'backups'],
    queryFn: () => api.admin.backups(),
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
    <div className="stack">
      <div>
        <Button
          variant="primary"
          disabled={createMutation.isPending}
          onClick={() => createMutation.mutate()}
        >
          {createMutation.isPending ? t('admin.creatingBackup') : t('admin.createBackup')}
        </Button>
      </div>

      {backupsQuery.isLoading ? (
        <LoadingState />
      ) : backupsQuery.isError ? (
        <ErrorState message={errorText(backupsQuery.error)} onRetry={() => void backupsQuery.refetch()} />
      ) : (backupsQuery.data ?? []).length === 0 ? (
        <Card>
          <EmptyState title={t('admin.tabBackups')} description={t('admin.emptyBackups')} />
        </Card>
      ) : (
        <Card className="card-list">
          {(backupsQuery.data ?? []).map((b) => (
            <div key={b.name} className="list-row" style={{ flexWrap: 'wrap' }}>
              <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
                <span className="truncate" style={{ fontWeight: 600, fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)' }}>
                  {b.name}
                </span>
                <span className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
                  {fmtDateTime(b.createdAt)} · {fmtBytes(b.size)} · v{b.version} · {reasonLabel(b.reason)}
                </span>
              </div>
              <div className="row">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={downloading === b.name}
                  onClick={() => void handleDownload(b.name)}
                >
                  <IconDownload size={16} />
                  {t('admin.downloadBackup')}
                </Button>
                <Button variant="danger-soft" size="sm" onClick={() => setDeleteTarget(b)}>
                  <IconTrash size={15} />
                  {t('common.delete')}
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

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
    </div>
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

  const installMutation = useMutation({
    mutationFn: (version: string) =>
      installUpdate(version, (v) => withPasswordConfirm(() => api.admin.installUpdate(v))),
    onSuccess: (result) => {
      void queries.invalidateQueries({ queryKey: ['admin'] })
      if (result === 'done') {
        lookForUpdate()
        toast.show(t('admin.installDone'), 'primary')
      } else {
        toast.show(t(result === 'failed' ? 'admin.installFailed' : 'admin.installUnclear'), 'danger')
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

  const stateTone =
    data.state === 'current' ? 'primary' : data.state === 'outdated' ? 'warning' : 'neutral'
  const stateLabel =
    data.state === 'current'
      ? t('admin.updateStateCurrent')
      : data.state === 'outdated'
        ? t('admin.updateStateOutdated')
        : t('admin.updateStateUnknown')

  return (
    <div className="stack">
      <Card>
        <div className="stack">
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <div className="row">
              <h2 className="card-title">{t('admin.tabUpdates')}</h2>
              <Badge tone={stateTone}>{stateLabel}</Badge>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={checkMutation.isPending || installMutation.isPending}
              onClick={() => checkMutation.mutate()}
            >
              <IconSync size={16} />
              {checkMutation.isPending ? t('admin.checking') : t('admin.checkNow')}
            </Button>
          </div>

          <div className="grid-2">
            <div className="stack-sm">
              <span className="stat-label">{t('admin.installedVersion')}</span>
              <span className="tabular" style={{ fontWeight: 700, fontSize: 'var(--text-lg)' }}>
                {data.installed.version}
              </span>
              <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {t('admin.commit')}: {data.installed.commit ?? NULL_DISPLAY}
              </span>
              <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {t('admin.builtAt')}: {fmtDateTime(data.installed.builtAt)}
              </span>
            </div>

            <div className="stack-sm">
              <span className="stat-label">{t('admin.latestVersion')}</span>
              <span className="tabular" style={{ fontWeight: 700, fontSize: 'var(--text-lg)' }}>
                {data.latest ? data.latest.version : NULL_DISPLAY}
              </span>
              {data.latest ? (
                <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                  {fmtDateTime(data.latest.publishedAt)}
                </span>
              ) : data.reason ? (
                <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                  {data.reason === 'not_configured'
                    ? t('admin.reasonNotConfigured')
                    : t('admin.reasonUnreachable')}
                </span>
              ) : null}
              <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {t('admin.checkedAt')}: {fmtDateTime(data.checkedAt)}
              </span>
            </div>
          </div>

          {installable ? (
            <div className="stack-sm">
              <Button variant="primary" disabled={installMutation.isPending} onClick={() => installMutation.mutate(data.latest?.version ?? '')}>
                {installMutation.isPending
                  ? t('admin.installing')
                  : t('admin.installUpdate', { version: data.latest?.version })}
              </Button>
              <span className="muted" role="status" style={{ fontSize: 'var(--text-sm)' }}>
                {installMutation.isPending ? t('admin.installingHint') : t('admin.installHint')}
              </span>
            </div>
          ) : null}

          <div className="row" style={{ flexWrap: 'wrap' }}>
            {data.latest?.url ? (
              <a
                href={data.latest.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                {t('admin.openRelease')}
              </a>
            ) : null}
            {data.workflowUrl && !data.canInstall ? (
              <a
                href={data.workflowUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm"
              >
                {t('admin.openWorkflow')}
              </a>
            ) : null}
          </div>

          {data.workflowRun && !data.canInstall ? (
            <div className="notice">
              <div className="row-between" style={{ flex: 1, flexWrap: 'wrap' }}>
                <span>
                  <strong>{t('admin.lastWorkflowRun')}:</strong> {data.workflowRun.status}
                  {data.workflowRun.conclusion ? ` (${data.workflowRun.conclusion})` : ''} ·{' '}
                  {fmtDateTime(data.workflowRun.at)}
                </span>
                <a href={data.workflowRun.url} target="_blank" rel="noopener noreferrer">
                  {t('admin.openWorkflow')}
                </a>
              </div>
            </div>
          ) : null}

          {data.latest?.notes ? (
            <div className="stack-sm">
              <span className="stat-label">{t('admin.releaseNotes')}</span>
              <pre
                style={{
                  margin: 0,
                  padding: 'var(--sp-3)',
                  borderRadius: 'var(--r-md)',
                  background: 'var(--surface-subtle)',
                  border: '1px solid var(--border)',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 'var(--text-sm)',
                }}
              >
                {data.latest.notes}
              </pre>
            </div>
          ) : null}
        </div>
      </Card>

      <Card>
        <div className="card-header">
          <h2 className="card-title">{t('admin.deployments')}</h2>
        </div>
        {data.deployments.length === 0 ? (
          <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
            {t('admin.emptyDeployments')}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('admin.installedVersion')}</th>
                  <th>Action</th>
                  <th>Status</th>
                  <th>{t('admin.createdAt')}</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {data.deployments.map((d, idx) => (
                  <tr key={`${d.at}-${idx}`}>
                    <td style={{ fontWeight: 600 }}>
                      {d.version}
                      {d.previous ? <span className="muted"> ← {d.previous}</span> : null}
                    </td>
                    <td>{d.action === 'deploy' ? t('admin.actionDeploy') : t('admin.actionRollback')}</td>
                    <td>
                      <Badge tone={d.status === 'success' ? 'primary' : 'danger'}>
                        {d.status === 'success' ? t('admin.statusSuccess') : t('admin.statusFailed')}
                      </Badge>
                    </td>
                    <td>{fmtDateTime(d.at)}</td>
                    <td style={{ whiteSpace: 'normal' }}>{d.message ?? NULL_DISPLAY}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

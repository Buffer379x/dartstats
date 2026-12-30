import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api } from '../api/endpoints'
import type { CreatedLink, Player } from '../api/types'
import { useCreateGuest, usePlayers } from '../app/players'
import { useSession } from '../app/session'
import { errorText, fmtDateTime } from '../ui/format'
import { IconCopy, IconPlus } from '../ui/icons'
import { Modal } from '../ui/Modal'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  OfflineBanner,
  TextInput,
  Toggle,
} from '../ui/primitives'
import { useToast } from '../ui/Toast'
import './MasterDetail.css'

export function PlayersScreen() {
  const { t } = useTranslation()
  const { state } = useSession()
  const toast = useToast()
  const queries = useQueryClient()
  const offline = state.status === 'ready' && state.offline

  const playersQuery = usePlayers()
  const createGuest = useCreateGuest()
  const claimsQuery = useQuery({
    queryKey: ['claims'],
    queryFn: () => api.claims(),
    enabled: !offline,
  })

  const [showArchived, setShowArchived] = useState(false)
  const [newGuestName, setNewGuestName] = useState('')
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<Player | null>(null)
  const [renameText, setRenameText] = useState('')
  const [createdInvite, setCreatedInvite] = useState<CreatedLink | null>(null)

  const updateGuestMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { name?: string; archived?: boolean } }) =>
      api.updateGuest(id, body),
    onSuccess: () => {
      setRenaming(null)
      void queries.invalidateQueries({ queryKey: ['players'] })
      toast.show(t('common.saved'), 'primary')
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const claimGuestMutation = useMutation({
    mutationFn: (guestId: string) => api.claimGuest(guestId),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['claims'] })
      toast.show(t('players.claimSent'), 'primary')
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const decideClaimMutation = useMutation({
    mutationFn: ({ id, approve }: { id: number; approve: boolean }) =>
      approve ? api.approveClaim(id) : api.rejectClaim(id),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ['claims'] })
      void queries.invalidateQueries({ queryKey: ['players'] })
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const inviteMutation = useMutation({
    mutationFn: (guestPlayerId: string) => api.createInvitation({ guestPlayerId }),
    onSuccess: (link) => setCreatedInvite(link),
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const players = useMemo(() => playersQuery.data ?? [], [playersQuery.data])
  const members = useMemo(() => players.filter((p) => p.type === 'user'), [players])
  const guests = useMemo(
    () => players.filter((p) => p.type === 'guest' && (showArchived || !p.archived)),
    [players, showArchived],
  )
  const claims = claimsQuery.data ?? []

  const handleCreateGuest = async (e: FormEvent) => {
    e.preventDefault()
    const clean = newGuestName.trim()
    if (!clean) return
    setCreating(true)
    try {
      await createGuest(clean)
      setNewGuestName('')
      toast.show(t('common.saved'), 'primary')
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setCreating(false)
    }
  }

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      toast.show(t('common.copied'), 'primary')
    } catch {
      toast.show(url)
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">{t('players.title')}</h1>
      </div>

      {offline ? <OfflineBanner /> : null}

      {/* Pending claims */}
      {claims.length > 0 ? (
        <section className="stack-sm">
          <h2 className="section-title">{t('players.pendingClaims')}</h2>
          <Card className="card-list">
            {claims.map((claim) => (
              <div key={claim.id} className="list-row" style={{ flexWrap: 'wrap' }}>
                <div className="stack-sm" style={{ gap: 2 }}>
                  <span>
                    {t('players.claimDescription', {
                      user: claim.user.name,
                      guest: claim.guest.name,
                    })}
                  </span>
                  <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                    {fmtDateTime(claim.createdAt)}
                  </span>
                </div>
                <div className="row">
                  {claim.canDecide ? (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={decideClaimMutation.isPending}
                        onClick={() => decideClaimMutation.mutate({ id: claim.id, approve: true })}
                      >
                        {t('players.approve')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={decideClaimMutation.isPending}
                        onClick={() => decideClaimMutation.mutate({ id: claim.id, approve: false })}
                      >
                        {t('players.reject')}
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={decideClaimMutation.isPending}
                      onClick={() => decideClaimMutation.mutate({ id: claim.id, approve: false })}
                    >
                      {t('players.withdraw')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </Card>
        </section>
      ) : null}

      {/* Add Guest inline */}
      <Card>
        <form className="row" onSubmit={handleCreateGuest}>
          <TextInput
            aria-label={t('players.createGuest')}
            placeholder={t('newMatch.guestNamePlaceholder')}
            value={newGuestName}
            onChange={(e) => setNewGuestName(e.target.value)}
            disabled={creating}
          />
          <Button type="submit" variant="primary" disabled={creating || !newGuestName.trim()}>
            <IconPlus size={18} />
            {t('players.createGuest')}
          </Button>
        </form>
      </Card>

      {playersQuery.isLoading ? (
        <LoadingState />
      ) : playersQuery.isError ? (
        <ErrorState message={errorText(playersQuery.error)} onRetry={() => void playersQuery.refetch()} />
      ) : (
        <div className="grid-2-md">
          {/* Members */}
          <section className="stack-sm">
            <h2 className="section-title">
              {t('players.members')} ({members.length})
            </h2>
            <Card className="card-list">
              {members.map((p) => (
                <div key={p.id} className="list-row">
                  <div className="row" style={{ minWidth: 0 }}>
                    <span className="truncate" style={{ fontWeight: 600 }}>
                      {p.name}
                    </span>
                    {p.isMe ? <Badge tone="primary">{t('common.you')}</Badge> : null}
                  </div>
                  <Link to={`/stats?player=${p.id}`} className="btn btn-ghost btn-sm">
                    {t('players.viewStats')}
                  </Link>
                </div>
              ))}
            </Card>
          </section>

          {/* Guests */}
          <section className="stack-sm">
            <div className="row-between" style={{ flexWrap: 'wrap' }}>
              <h2 className="section-title">
                {t('players.guests')} ({guests.length})
              </h2>
              <Toggle
                id="show-archived"
                label={t('players.showArchived')}
                checked={showArchived}
                onChange={setShowArchived}
              />
            </div>

            {guests.length === 0 ? (
              <Card>
                <EmptyState title={t('players.guests')} description={t('players.emptyGuests')} />
              </Card>
            ) : (
              <Card className="card-list">
                {guests.map((g) => (
                  <div key={g.id} className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 'var(--sp-2)' }}>
                    <div className="row-between">
                      <div className="row" style={{ minWidth: 0 }}>
                        <span className="truncate" style={{ fontWeight: 600 }}>
                          {g.name}
                        </span>
                        {g.archived ? <Badge tone="neutral">{t('common.archived')}</Badge> : null}
                      </div>
                      <Link to={`/stats?player=${g.id}`} className="btn btn-ghost btn-sm">
                        {t('players.viewStats')}
                      </Link>
                    </div>
                    <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {g.canManage && !offline ? (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setRenaming(g)
                              setRenameText(g.name)
                            }}
                          >
                            {t('players.rename')}
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={updateGuestMutation.isPending}
                            onClick={() =>
                              updateGuestMutation.mutate({ id: g.id, body: { archived: !g.archived } })
                            }
                          >
                            {g.archived ? t('players.unarchive') : t('players.archive')}
                          </Button>
                          {!g.archived ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={inviteMutation.isPending}
                              onClick={() => inviteMutation.mutate(g.id)}
                            >
                              {t('players.inviteGuest')}
                            </Button>
                          ) : null}
                        </>
                      ) : null}

                      {!offline && !g.archived ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={claimGuestMutation.isPending}
                          onClick={() => claimGuestMutation.mutate(g.id)}
                        >
                          {t('players.claimMe')}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </Card>
            )}
          </section>
        </div>
      )}

      {/* Rename guest modal */}
      <Modal
        open={renaming !== null}
        title={t('players.rename')}
        onClose={() => setRenaming(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenaming(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={updateGuestMutation.isPending || !renameText.trim()}
              onClick={() => {
                if (renaming) {
                  updateGuestMutation.mutate({ id: renaming.id, body: { name: renameText.trim() } })
                }
              }}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('players.guestName')} htmlFor="rename-guest-input">
          <TextInput
            id="rename-guest-input"
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
          />
        </Field>
      </Modal>

      {/* Created invitation link modal */}
      <Modal
        open={createdInvite !== null}
        title={t('players.inviteCreatedTitle')}
        onClose={() => setCreatedInvite(null)}
        footer={
          <Button variant="primary" onClick={() => setCreatedInvite(null)}>
            {t('common.close')}
          </Button>
        }
      >
        {createdInvite ? (
          <div className="stack">
            <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
              {t('players.inviteCreatedDesc')}
            </p>
            <TextInput readOnly value={createdInvite.url} onFocus={(e) => e.currentTarget.select()} />
            <div className="row-between">
              <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
                {t('auth.linkExpires', { date: fmtDateTime(createdInvite.expiresAt) })}
              </span>
              <Button variant="secondary" size="sm" onClick={() => copyLink(createdInvite.url)}>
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

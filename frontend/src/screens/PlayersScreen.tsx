import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api } from '../api/endpoints'
import type { CreatedLink, Player } from '../api/types'
import { forgetPlayed } from '../app/ghosts'
import { useCreateGuest, usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { errorText, fmtDay } from '../ui/format'
import { IconChevronRight, IconMore } from '../ui/icons'
import { LinkDialog } from '../ui/LinkDialog'
import { useLayout } from '../ui/layout'
import { Modal } from '../ui/Modal'
import { PageHeader } from '../ui/PageHeader'
import { Block, Button, ErrorState, Field, GuestTag, LoadingState, OfflineBanner, Section, Tag, TextInput, Toggle } from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { MergeDialog, ResetPlayerDialog } from './PlayerData'

export function PlayersScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const layout = useLayout()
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
  const [openGuest, setOpenGuest] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<Player | null>(null)
  const [renameText, setRenameText] = useState('')
  const [merging, setMerging] = useState<Player | null>(null)
  const [emptying, setEmptying] = useState<Player | null>(null)
  const [createdInvite, setCreatedInvite] = useState<{ link: CreatedLink; name: string } | null>(null)

  const updateGuestMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { name?: string; archived?: boolean } }) =>
      api.updateGuest(id, body),
    onSuccess: (_, { id }) => {
      setRenaming((open) => (open?.id === id ? null : open))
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
      void queries.invalidateQueries({ queryKey: ['stats'] })
      forgetPlayed(queries)
    },
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const inviteMutation = useMutation({
    mutationFn: (guest: Player) => api.createInvitation({ guestPlayerId: guest.id }),
    onSuccess: (link, guest) => setCreatedInvite({ link, name: guest.name }),
    onError: (err) => toast.show(errorText(err), 'danger'),
  })

  const players = useMemo(() => playersQuery.data ?? [], [playersQuery.data])
  const members = useMemo(() => players.filter((p) => p.type === 'user'), [players])
  const guests = useMemo(
    () => players.filter((p) => p.type === 'guest' && (showArchived || !p.archived)),
    [players, showArchived],
  )
  // Members tidy up their own guests. Into an account only administrators merge, everybody else asks for it.
  const mergeTargets = (guest: Player | null) =>
    players.filter((p) => p.id !== guest?.id && !p.archived && (p.canManage || me.role === 'admin'))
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

  const actionsFor = guests.find((g) => g.id === openGuest) ?? null
  // One at a time, so that a link never ends up with the wrong person.
  const busy = inviteMutation.isPending || claimGuestMutation.isPending || updateGuestMutation.isPending
  const act = (action: () => void) => {
    setOpenGuest(null)
    action()
  }

  return (
    <div className="page">
      <PageHeader title={t('players.title')} back={layout === 'phone' ? '/profile' : undefined} />

      {offline ? <OfflineBanner /> : null}

      {claims.length > 0 ? (
        <Section title={t('players.pendingClaims')}>
          <Block className="block-rows">
            {claims.map((claim) => (
              <div key={claim.id} className="option-row wrap">
                <span>
                  {t('players.claimDescription', { user: claim.user.name, guest: claim.guest.name })}{' '}
                  <span className="small muted">{fmtDay(claim.createdAt)}</span>
                </span>
                <div className="row">
                  {claim.canDecide ? (
                    <Button
                      size="sm"
                      disabled={decideClaimMutation.isPending}
                      onClick={() => decideClaimMutation.mutate({ id: claim.id, approve: true })}
                    >
                      {t('players.approve')}
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={decideClaimMutation.isPending}
                    onClick={() => decideClaimMutation.mutate({ id: claim.id, approve: false })}
                  >
                    {claim.canDecide ? t('players.reject') : t('players.withdraw')}
                  </Button>
                </div>
              </div>
            ))}
          </Block>
        </Section>
      ) : null}

      {playersQuery.isLoading ? (
        <LoadingState />
      ) : playersQuery.isError ? (
        <ErrorState message={errorText(playersQuery.error)} onRetry={() => void playersQuery.refetch()} />
      ) : (
        <div className="columns">
          <Section title={t('players.members')}>
            <Block className="block-rows">
              {members.map((p) => (
                <Link key={p.id} to={`/stats?player=${p.id}`} className="nav-row">
                  <span className="grow truncate">
                    {p.name}
                    <span className="sr-only">, {t('nav.stats')}</span>
                  </span>
                  {p.isMe ? <Tag>{t('common.you')}</Tag> : null}
                  <IconChevronRight size={18} />
                </Link>
              ))}
            </Block>
          </Section>

          <Section title={t('players.guests')}>
            <form className="row" onSubmit={handleCreateGuest}>
              <TextInput
                aria-label={t('newMatch.guestNamePlaceholder')}
                placeholder={t('newMatch.guestNamePlaceholder')}
                value={newGuestName}
                onChange={(e) => setNewGuestName(e.target.value)}
                disabled={creating}
              />
              <Button type="submit" disabled={creating || !newGuestName.trim()}>
                {t('newMatch.addGuest')}
              </Button>
            </form>
            {guests.length === 0 ? (
              <p className="muted">{t('players.emptyGuests')}</p>
            ) : (
              <Block className="block-rows">
                {guests.map((g) => (
                  <button key={g.id} type="button" className="menu-row" onClick={() => setOpenGuest(g.id)}>
                    <span className="grow truncate">{g.name}</span>
                    <GuestTag />
                    {g.archived ? <Tag>{t('common.archived')}</Tag> : null}
                    <IconMore size={20} />
                  </button>
                ))}
              </Block>
            )}
            {players.some((p) => p.type === 'guest' && p.archived) ? (
              <Toggle id="show-archived" label={t('players.showArchived')} checked={showArchived} onChange={setShowArchived} />
            ) : null}
          </Section>
        </div>
      )}

      <Modal open={actionsFor !== null} title={actionsFor?.name ?? ''} onClose={() => setOpenGuest(null)}>
        {actionsFor ? (
          <Block className="block-rows">
            <Link to={`/stats?player=${actionsFor.id}`} className="nav-row">
              <span className="grow">{t('nav.stats')}</span>
              <IconChevronRight size={18} />
            </Link>
            {!offline && !actionsFor.archived ? (
              <button type="button" className="menu-row" disabled={busy} onClick={() => act(() => claimGuestMutation.mutate(actionsFor.id))}>
                {t('players.claimMe')}
              </button>
            ) : null}
            {actionsFor.canManage && !offline ? (
              <>
                {!actionsFor.archived ? (
                  <button type="button" className="menu-row" disabled={busy} onClick={() => act(() => inviteMutation.mutate(actionsFor))}>
                    {t('players.inviteGuest')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="menu-row"
                  disabled={busy}
                  onClick={() =>
                    act(() => {
                      setRenaming(actionsFor)
                      setRenameText(actionsFor.name)
                    })
                  }
                >
                  {t('players.rename')}
                </button>
                <button
                  type="button"
                  className="menu-row"
                  disabled={busy}
                  onClick={() =>
                    act(() => updateGuestMutation.mutate({ id: actionsFor.id, body: { archived: !actionsFor.archived } }))
                  }
                >
                  {actionsFor.archived ? t('players.unarchive') : t('players.archive')}
                </button>
                {mergeTargets(actionsFor).length > 0 ? (
                  <button type="button" className="menu-row" disabled={busy} onClick={() => act(() => setMerging(actionsFor))}>
                    {t('players.merge')}
                  </button>
                ) : null}
                <button type="button" className="menu-row menu-row-danger" disabled={busy} onClick={() => act(() => setEmptying(actionsFor))}>
                  {t('players.reset')}
                </button>
              </>
            ) : null}
          </Block>
        ) : null}
      </Modal>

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

      <MergeDialog guest={merging} targets={mergeTargets(merging)} onClose={() => setMerging(null)} />
      <ResetPlayerDialog player={emptying} onClose={() => setEmptying(null)} />

      <LinkDialog
        link={createdInvite?.link ?? null}
        title={t('players.inviteFor', { name: createdInvite?.name })}
        description={t('players.inviteCreatedDesc')}
        onClose={() => setCreatedInvite(null)}
      />
    </div>
  )
}

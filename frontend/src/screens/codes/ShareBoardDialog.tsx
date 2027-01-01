import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../../api/endpoints'
import { errorText } from '../../ui/format'
import { Modal } from '../../ui/Modal'
import { Button, ErrorState, LoadingState } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { CodeCard } from './CodeCard'

/** Opens the score to everybody who has the code. Nothing is shared before the button says so. */
export function ShareBoardDialog({ matchId, open, onClose }: { matchId: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Modal open={open} title={t('codes.boardTitle')} onClose={onClose}>
      {open ? <ShareBoard matchId={matchId} /> : null}
    </Modal>
  )
}

function ShareBoard({ matchId }: { matchId: string }) {
  const { t } = useTranslation()
  const toast = useToast()
  const queries = useQueryClient()
  const [busy, setBusy] = useState(false)
  const key = ['shared-board', matchId]
  const board = useQuery({
    queryKey: key,
    // One that is open already may still show another match.
    queryFn: async () => ((await api.sharedBoard()) ? api.shareBoard(matchId) : null),
    staleTime: 0,
    gcTime: 0,
  })

  const change = async (share: boolean) => {
    setBusy(true)
    try {
      queries.setQueryData(key, share ? await api.shareBoard(matchId) : (await api.closeBoard(), null))
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  if (board.isPending) return <LoadingState />
  if (board.isError) return <ErrorState message={errorText(board.error)} onRetry={() => void board.refetch()} />
  if (!board.data) {
    return (
      <div className="stack">
        <p>{t('codes.boardDesc')}</p>
        <p className="muted">{t('codes.boardPrivacy')}</p>
        <Button variant="primary" size="lg" full disabled={busy} onClick={() => void change(true)}>
          {t('codes.boardStart')}
        </Button>
      </div>
    )
  }
  return (
    <div className="stack">
      <CodeCard {...board.data} hint={t('codes.boardHint', { address: board.data.url.replace(/^https?:\/\//, '').replace(/#.*/, '') })} />
      <p className="small muted">{t('codes.boardFollows')}</p>
      <Button variant="danger-soft" full disabled={busy} onClick={() => void change(false)}>
        {t('codes.boardStop')}
      </Button>
    </div>
  )
}

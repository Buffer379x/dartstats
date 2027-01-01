import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../../api/endpoints'
import { errorText } from '../../ui/format'
import { Modal } from '../../ui/Modal'
import { Button, ErrorState, LoadingState, Notice } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { CodeCard } from './CodeCard'

const KEY = ['shared-board']

/** The own board, if one is open. Only looks: nothing is shared before a button says so. */
const useSharedBoard = () =>
  useQuery({ queryKey: KEY, queryFn: async () => (await api.sharedBoard()) ?? null, staleTime: 0, gcTime: 0 })

/** Opens the score to everybody who has the code. Without a match it only offers to stop. */
export function ShareBoardDialog({ matchId, open, onClose }: { matchId?: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Modal open={open} title={t('codes.boardTitle')} onClose={onClose}>
      {open ? <ShareBoard matchId={matchId} onClose={onClose} /> : null}
    </Modal>
  )
}

function ShareBoard({ matchId, onClose }: { matchId?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const queries = useQueryClient()
  const [busy, setBusy] = useState(false)
  const board = useSharedBoard()

  const change = async (act: () => Promise<unknown>) => {
    setBusy(true)
    try {
      // An answer already on its way would show the state from before.
      await queries.cancelQueries({ queryKey: KEY })
      queries.setQueryData(KEY, (await act()) ?? null)
      if (!matchId) onClose()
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
        {matchId ? (
          <Button variant="primary" size="lg" full disabled={busy} onClick={() => void change(() => api.shareBoard(matchId))}>
            {t('codes.boardStart')}
          </Button>
        ) : null}
      </div>
    )
  }
  const { matchId: shown, ...card } = board.data
  return (
    <div className="stack">
      {matchId && shown !== matchId ? (
        <Notice>
          <span>{t('codes.boardOther')}</span>
          <Button size="sm" disabled={busy} onClick={() => void change(() => api.shareBoard(matchId))}>
            {t('codes.boardSwitch')}
          </Button>
        </Notice>
      ) : null}
      <CodeCard {...card} hint={t('codes.boardHint', { address: card.url.replace(/^https?:\/\//, '').replace(/#.*/, '') })} />
      <p className="small muted">{t('codes.boardFollows')}</p>
      <Button variant="danger-soft" full disabled={busy} onClick={() => void change(api.closeBoard)}>
        {t('codes.boardStop')}
      </Button>
    </div>
  )
}

/** A reminder that the own score is open to others, with the way to end it after the match is over. */
export function SharedBoardNotice() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const board = useSharedBoard()
  return (
    <>
      {board.data ? (
        <Notice>
          <span>{t('codes.boardRunning')}</span>
          <Button size="sm" onClick={() => setOpen(true)}>
            {t('codes.boardOpen')}
          </Button>
        </Notice>
      ) : null}
      <ShareBoardDialog open={open} onClose={() => setOpen(false)} />
    </>
  )
}

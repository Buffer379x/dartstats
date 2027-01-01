import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import { useSession } from '../app/session'
import { errorText } from '../ui/format'
import { PageHeader } from '../ui/PageHeader'
import { Button, LoadingState, Notice, OfflineBanner } from '../ui/primitives'
import { useToast } from '../ui/Toast'
import { codeInHash } from './codes/code'
import { CodeForm } from './codes/CodeForm'
import './codes/Codes.css'

const CODE_LENGTH = 6

/** For those who were invited: in with the code, then wait for the match. */
export function LobbyScreen() {
  const { t } = useTranslation()
  const { hash } = useLocation()
  const navigate = useNavigate()
  const { state } = useSession()
  const offline = state.status === 'ready' && state.offline
  const code = codeInHash(hash)
  return (
    <div className="page lobby">
      <PageHeader title={t('codes.joinTitle')} back="/" />
      {offline ? <OfflineBanner message={t('codes.needsConnection')} /> : null}
      {code.length === CODE_LENGTH ? (
        <Waiting key={code} code={code} />
      ) : (
        <div className="stack block">
          {code ? (
            <Notice role="alert">
              <span>{t('codes.ended')}</span>
            </Notice>
          ) : null}
          <p className="muted">{t('codes.joinDesc')}</p>
          <CodeForm submit={t('codes.next')} length={CODE_LENGTH} onCode={(typed) => navigate(`/lobby#${typed}`, { replace: true })} />
        </div>
      )}
    </div>
  )
}

function Waiting({ code }: { code: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queries = useQueryClient()
  const [busy, setBusy] = useState(false)
  const key = ['lobby', code]
  const query = useQuery({
    queryKey: key,
    queryFn: () => api.lobby(code),
    refetchInterval: (q) => (q.state.error instanceof ApiError && q.state.error.status === 404 ? false : 2_500),
    staleTime: 0,
    gcTime: 0,
  })
  const lobby = query.data
  const target = lobby?.matchId ? `/match/${lobby.matchId}` : lobby?.isHost ? '/play' : null

  useEffect(() => {
    if (target) navigate(target, { replace: true })
  }, [target, navigate])

  const act = async (joining: boolean) => {
    setBusy(true)
    try {
      if (joining) {
        // An answer already on its way would show the state from before.
        await queries.cancelQueries({ queryKey: key })
        queries.setQueryData(key, await api.joinLobby(code))
      } else {
        await api.leaveLobby(code)
        navigate('/', { replace: true })
      }
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  // The last answer stays valid through a short gap, but not once the code has ended.
  if (query.error && (!lobby || (query.error instanceof ApiError && query.error.status === 404))) {
    const ended = query.error instanceof ApiError && query.error.status === 404
    return (
      <div className="stack block">
        <Notice tone={ended ? 'neutral' : 'warning'} role="alert">
          <span>{ended ? t('codes.ended') : errorText(query.error)}</span>
        </Notice>
        <Button onClick={() => navigate('/lobby', { replace: true })}>{t('codes.otherCode')}</Button>
      </div>
    )
  }
  if (!lobby || target) return <LoadingState />

  return (
    <div className="stack block">
      <p role="status">
        {t(lobby.started ? 'codes.startedWithout' : lobby.joined ? 'codes.waiting' : 'codes.invitedBy', { name: lobby.host })}
      </p>
      {lobby.players.length > 0 ? (
        <ul className="lobby-players" aria-label={t('newMatch.participants')}>
          {lobby.players.map((p) => (
            <li key={p.playerId}>{p.name}</li>
          ))}
        </ul>
      ) : null}
      {lobby.joined ? (
        lobby.started ? null : (
          <Button disabled={busy} onClick={() => void act(false)}>
            {t('codes.leave')}
          </Button>
        )
      ) : lobby.started ? null : (
        <>
          <p className="muted">{t('codes.joinConsent')}</p>
          <Button variant="primary" size="lg" full disabled={busy} onClick={() => void act(true)}>
            {t('codes.join')}
          </Button>
        </>
      )}
    </div>
  )
}

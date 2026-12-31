import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api } from '../../api/endpoints'
import type { MatchDetail } from '../../api/types'
import { replay } from '../../engine'
import { engineSides, isUnsynced, loadAllLocal, toListItem } from '../../match/localMatch'
import { useMatchDetail } from '../../match/useMatchDetail'
import { errorText, fmtDateTime } from '../../ui/format'
import { formatModeShort, mergeMatchLists, sideDisplayName } from '../../ui/matchHelpers'
import { Card, EmptyState, ErrorState, Field, LoadingState, SelectInput } from '../../ui/primitives'
import { MatchStatsView } from './MatchStatsView'

/** Statistics screen, limited to one of the latest finished matches. */
export function SingleMatchStats({ offline }: { offline: boolean }) {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState('')
  const localQuery = useQuery({ queryKey: ['local-matches'], queryFn: loadAllLocal, networkMode: 'always' })
  const recentQuery = useQuery({
    queryKey: ['matches', 'recent'],
    queryFn: ({ signal }) => api.matches({ status: 'finished' }, signal),
    enabled: !offline,
  })
  const matches = useMemo(
    () => {
      const server = recentQuery.data?.data ?? []
      // A match that was only watched on this device can be further along on the server.
      const local = (localQuery.data ?? []).filter((m) => isUnsynced(m) || !server.some((s) => s.id === m.id))
      return mergeMatchLists(local.map(toListItem), server).filter((m) => m.status === 'finished')
    },
    [localQuery.data, recentQuery.data],
  )
  const id = matches.some((m) => m.id === chosen) ? chosen : (matches[0]?.id ?? null)
  const { query, detail } = useMatchDetail(id, offline)

  if (localQuery.isLoading || recentQuery.isLoading) return <LoadingState />
  if (recentQuery.isError && matches.length === 0) {
    return <ErrorState message={errorText(recentQuery.error)} onRetry={() => void recentQuery.refetch()} />
  }
  if (!id) {
    return (
      <Card>
        <EmptyState title={t('stats.noFinishedMatch')} />
      </Card>
    )
  }

  return (
    <>
      <Card>
        <Field label={t('stats.match')} htmlFor="stats-match">
          <SelectInput id="stats-match" value={id} onChange={(e) => setChosen(e.target.value)}>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.sides.map(sideDisplayName).join(' vs. ')} · ${formatModeShort(m.config)} · ${fmtDateTime(m.startedAt)}`}
              </option>
            ))}
          </SelectInput>
          <Link to="/history" className="field-hint">
            {t('stats.olderMatches')}
          </Link>
        </Field>
      </Card>
      {detail ? (
        <ReplayedMatch key={detail.id} detail={detail} />
      ) : query.isError ? (
        <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <LoadingState />
      )}
    </>
  )
}

function ReplayedMatch({ detail }: { detail: MatchDetail }) {
  const state = useMemo(() => replay(detail.config, engineSides(detail), detail.events), [detail])
  return <MatchStatsView meta={detail} state={state} />
}

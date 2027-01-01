import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api, type StatsFilter } from '../../api/endpoints'
import { useMe } from '../../app/session'
import { errorText } from '../../ui/format'
import { formatPlace } from '../../ui/modes'
import { Block, EmptyState, ErrorState, Field, LoadingState, Section, SelectInput, Toggle } from '../../ui/primitives'
import { MEASURES, rank } from './measures'
import './Ranking.css'

/** Everybody by one figure. A tap leads to the statistics behind it. */
export function Ranking({ period, periodFilter, onPlayer }: {
  period: Pick<StatsFilter, 'from' | 'to'>
  /** Chooses the period. Stands next to the choice of the figure. */
  periodFilter: ReactNode
  onPlayer: (id: string, context: string) => void
}) {
  const { t } = useTranslation()
  const me = useMe()
  const [chosen, setChosen] = useState('average')
  const [training, setTraining] = useState(false)
  const measure = MEASURES[chosen]
  const filter: StatsFilter = { ...period, ...(training ? {} : { context: 'match' }) }
  const query = useQuery({
    queryKey: ['stats', 'rankings', filter],
    queryFn: ({ signal }) => api.rankings(filter, signal),
    // Nobody is shown from memory who has withdrawn since.
    staleTime: 0,
    gcTime: 0,
  })
  const list = rank(query.data ?? [], measure)
  const top = Math.max(...list.map(({ value }) => value)) || 1

  return (
    <>
      <Block className="ranking-filters">
        {periodFilter}
        <Field label={t('ranking.by')} htmlFor="ranking-measure">
          <SelectInput id="ranking-measure" value={chosen} onChange={(e) => setChosen(e.target.value)}>
            {Object.entries(MEASURES).map(([key, m]) => (
              <option key={key} value={key}>
                {t(m.label)}
              </option>
            ))}
          </SelectInput>
        </Field>
        {measure.competitive ? null : (
          <Toggle id="ranking-training" label={t('ranking.withTraining')} checked={training} onChange={setTraining} />
        )}
      </Block>

      {query.isLoading ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title={t('ranking.emptyTitle')} description={t('ranking.emptyDesc')} />
      ) : (
        <Section title={t(measure.label)} topic={measure.topic}>
          {measure.leastText ? <p className="small muted">{t(measure.leastText, { count: measure.least })}</p> : null}
          <ol className={`list ranking-list topic-${measure.topic}`} aria-label={t('stats.scopeRanking')}>
            {list.map(({ entry, value, place }) => (
              <li key={entry.playerId}>
                <button
                  type="button"
                  className={`list-row ${place === null ? 'ranking-list-few' : ''}`}
                  onClick={() => onPlayer(entry.playerId, measure.competitive || !training ? 'match' : '')}
                >
                  <span className="ranking-list-place fig fig-md">{formatPlace(place)}</span>
                  <span className="ranking-list-who">
                    <span className="ranking-list-name truncate">
                      {entry.name}
                      {entry.playerId === me.playerId ? <span className="muted"> ({t('common.you')})</span> : null}
                    </span>
                    <span className="small muted">{measure.note(entry)}</span>
                  </span>
                  <span className="ranking-list-bar" aria-hidden="true">
                    <span style={{ width: `${(value / top) * 100}%` }} />
                  </span>
                  <span className="fig fig-md">{measure.format(value)}</span>
                </button>
              </li>
            ))}
          </ol>
          {me.settings.statsVisibility === 'private' && list.some((r) => r.entry.playerId === me.playerId) ? (
            <p className="small muted">{t('ranking.private')}</p>
          ) : null}
        </Section>
      )}
    </>
  )
}

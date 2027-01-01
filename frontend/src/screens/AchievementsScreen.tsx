import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Achievement, Goal } from '../api/types'
import { usePlayers } from '../app/players'
import { useMe, useSession } from '../app/session'
import { GoalDialog } from '../goals/GoalDialog'
import { GoalRow } from '../goals/GoalRow'
import { goalKey, useGoals } from '../goals/goals'
import { errorText, fmtDate, fmtDec, fmtInt, fmtMonth } from '../ui/format'
import { TopicMark, type Topic } from '../ui/icons'
import { PageHeader } from '../ui/PageHeader'
import { Block, Button, ErrorState, LoadingState, OfflineBanner, Section } from '../ui/primitives'
import './AchievementsScreen.css'

/** What somebody has reached so far, and for oneself the goals for the week and the month. */
export function AchievementsScreen() {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useSession()
  const offline = state.status === 'ready' && state.offline
  const [params] = useSearchParams()
  const playerId = params.get('player') ?? me.playerId
  const own = playerId === me.playerId
  const players = usePlayers()
  const query = useQuery({
    queryKey: ['stats', playerId, 'achievements'],
    queryFn: ({ signal }) => api.achievements(playerId, signal),
    enabled: !offline,
    staleTime: 0,
  })
  const hidden = !own && query.isError
  const tiers = (query.data ?? []).flatMap((a) => a.tiers)
  const name = players.data?.find((p) => p.id === playerId)?.name

  return (
    <div className="page">
      <PageHeader
        title={own ? t('achievements.titleOwn') : name ? t('achievements.titleOf', { name }) : t('achievements.title')}
        back={own ? '/profile' : `/stats?player=${playerId}`}
      />
      {offline ? <OfflineBanner message={t('achievements.needsConnection')} /> : null}
      {own && !offline ? <Goals /> : null}
      {offline ? null : query.isLoading ? (
        <LoadingState />
      ) : query.isError && (!query.data || hidden) ? (
        // The statistics may have become private. An earlier answer is not shown any longer then.
        <ErrorState message={hidden && query.error instanceof ApiError && query.error.status === 404 ? t('stats.privateError') : errorText(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <div className="achievements-head">
            <h2 className="section-title">{t('achievements.title')}</h2>
            <span className="small muted">{t('achievements.count', { reached: tiers.filter((tier) => tier.reached).length, total: tiers.length })}</span>
          </div>
          <div className="achievements">
            {query.data?.map((a) => <Row key={a.kind} achievement={a} />)}
          </div>
        </>
      )}
    </div>
  )
}

const TOPIC: Record<Achievement['kind'], Topic> = {
  wins: 'games',
  streak: 'games',
  titles: 'games',
  matches: 'games',
  count180: 'scoring',
  average: 'scoring',
  nineMarks: 'scoring',
  checkout: 'finish',
  leg: 'finish',
  sessions: 'training',
  bobs27: 'training',
}

function Row({ achievement: { kind, value, tiers } }: { achievement: Achievement }) {
  const { t } = useTranslation()
  return (
    <div className={`section achievement topic-${TOPIC[kind]}`} role="group" aria-label={t(`achievements.kinds.${kind}`)}>
      <div className="achievement-head">
        <TopicMark topic={TOPIC[kind]} />
        <span className="grow">
          <span className="strong">{t(`achievements.kinds.${kind}`)}</span>
          <span className="small muted">{t(`achievements.about.${kind}`)}</span>
        </span>
        <span className="fig fig-lg">{kind === 'average' ? fmtDec(value, 1) : fmtInt(value)}</span>
      </div>
      <ol className="tiers">
        {tiers.map(({ goal, reached }) => {
          const inside = (
            <>
              <span className="fig fig-md">{goal}</span>
              <span className="tier-date">{reached ? fmtMonth(reached.date) : t('achievements.open')}</span>
            </>
          )
          return (
            <li key={goal}>
              {reached?.matchId ? (
                <Link className="tier tier-link" to={`/history?match=${reached.matchId}`} title={t('achievements.reachedOn', { goal, date: fmtDate(reached.date) })}>
                  {inside}
                </Link>
              ) : (
                <span className={`tier ${reached ? 'tier-reached' : ''}`}>{inside}</span>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Goals() {
  const { t } = useTranslation()
  const progress = useGoals(true)
  // null: closed, 'new': a further one.
  const [edited, setEdited] = useState<Goal | 'new' | null>(null)
  return (
    <Section title={t('goals.title')} aside={<Button size="sm" onClick={() => setEdited('new')}>{t('goals.add')}</Button>}>
      {progress.length === 0 ? (
        <p className="muted">{t('goals.none')}</p>
      ) : (
        <Block className="block-rows">
          {progress.map((p) => (
            <button key={goalKey(p.goal)} type="button" className="menu-row" onClick={() => setEdited(p.goal)}>
              <GoalRow {...p} />
            </button>
          ))}
        </Block>
      )}
      {edited ? <GoalDialog goals={progress.map((p) => p.goal)} known={edited === 'new' ? null : edited} onClose={() => setEdited(null)} /> : null}
    </Section>
  )
}

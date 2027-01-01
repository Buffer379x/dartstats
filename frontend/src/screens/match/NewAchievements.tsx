import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api } from '../../api/endpoints'
import type { Achievement } from '../../api/types'
import { useMe } from '../../app/session'

/** What was reached first in this very match, of each kind only the hardest. */
export function newIn(matchId: string, list: Achievement[]): { kind: Achievement['kind']; goal: number }[] {
  return list.flatMap(({ kind, tiers }) => {
    const last = tiers.findLast((tier) => tier.reached?.matchId === matchId)
    return last ? [{ kind, goal: last.goal }] : []
  })
}

/** Only for the signed-in player, and once the server has the whole match. */
export function NewAchievements({ matchId }: { matchId: string }) {
  const { t } = useTranslation()
  const me = useMe()
  const query = useQuery({
    queryKey: ['stats', me.playerId, 'achievements', matchId],
    queryFn: ({ signal }) => api.achievements(me.playerId, signal),
    staleTime: 0,
  })
  const list = query.data && !query.isFetching ? newIn(matchId, query.data) : []
  if (list.length === 0) return null
  return (
    <div className="new-achievements" role="status">
      <span>
        <span className="strong">{t('achievements.new')}</span>{' '}
        {list.map(({ kind, goal }) => t(`achievements.said.${kind}`, { count: goal })).join(', ')}
      </span>
      <Link to="/achievements" className="section-link">
        {t('achievements.all')}
      </Link>
    </div>
  )
}

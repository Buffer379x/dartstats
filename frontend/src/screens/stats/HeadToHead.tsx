import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { api, type MatchFilter } from '../../api/endpoints'
import type { PlayerStats } from '../../api/types'
import type { ModeName } from '../../engine'
import { fmtInt } from '../../ui/format'
import { modeName } from '../../ui/modes'
import { Section } from '../../ui/primitives'
import { MatchRow } from '../MatchRow'
import { StatLines } from './StatsSections'

/** How two players stand against each other, from the matches they were on different sides in. */
export function HeadToHead({
  record,
  name,
  modes,
  otherModes,
  matches,
}: {
  record: PlayerStats['opponents'][number]
  name: string
  modes: PlayerStats['modes']
  /** Of the opponent, from the same matches. Missing where their statistics are private. */
  otherModes?: PlayerStats['modes']
  /** What the latest matches are looked up with. The server lists only the own ones. */
  matches?: MatchFilter
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const latest = useQuery({
    queryKey: ['matches', 'versus', matches],
    queryFn: ({ signal }) => api.matches(matches!, signal),
    enabled: matches !== undefined,
  })
  const elsewhere = record.lost === null ? 0 : record.played - record.won - record.lost
  const rows = latest.data?.data.slice(0, 5) ?? []

  return (
    <Section title={t('stats.headToHead')} topic="games">
      <div className="duel">
        <span className="duel-name truncate">{name}</span>
        <span className="duel-score fig">
          <span>{record.won}</span>
          <span>:</span>
          <span className="stat-other">{fmtInt(record.lost)}</span>
        </span>
        <span className="duel-name truncate">{record.name}</span>
      </div>
      <p className="duel-note muted">
        {t('stats.versusMatches', { count: record.played })}
        {elsewhere > 0 ? `, ${t('stats.versusElsewhere', { count: elsewhere })}` : null}
      </p>
      <div className="duel-parts">
        <StatLines
          names={[name, record.name]}
          lines={[
            { label: t('newMatch.legs'), value: String(record.legsWon), other: fmtInt(record.legsLost) },
            ...(otherModes
              ? modes.map((m) => ({
                  label: modeName(m.mode as ModeName),
                  sub: t('stats.versusMatches', { count: m.played }),
                  value: String(m.won),
                  other: String(otherModes.find((o) => o.mode === m.mode)?.won ?? 0),
                }))
              : []),
          ]}
        />
        {rows.length > 0 ? (
          <div className="list">
            {rows.map((m) => (
              <MatchRow key={m.id} match={m} onClick={() => navigate(`/history?match=${m.id}`)} />
            ))}
          </div>
        ) : null}
      </div>
    </Section>
  )
}

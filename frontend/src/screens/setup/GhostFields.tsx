import type { UseQueryResult } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../../api/client'
import type { Ghost, GhostKind, GhostRules } from '../../api/types'
import type { GameConfig } from '../../engine'
import { canHaveGhost, ghostAverage } from '../../match/ghost'
import { errorText, fmtDec } from '../../ui/format'
import { Block, Choices, ErrorState, Field, LoadingState } from '../../ui/primitives'

/** Which of the own legs the ghost throws, and how good they were. Or why there are none. */
export function GhostFields({
  config,
  rules,
  ghost,
  query,
  onChange,
}: {
  config: GameConfig
  rules: GhostRules | undefined
  ghost: Ghost | null
  query: UseQueryResult<GhostRules[]>
  onChange: (kind: GhostKind) => void
}) {
  const { t } = useTranslation()
  if (!canHaveGhost(config)) return <Block><p className="small">{t('ghost.mode')}</p></Block>
  if (query.isLoading) return <LoadingState />
  if (query.isError) {
    const offline = query.error instanceof ApiError && query.error.isTransient
    return <ErrorState message={offline ? t('ghost.unavailable') : errorText(query.error)} onRetry={() => void query.refetch()} />
  }
  if (!rules || !ghost) return <Block><p className="small">{t('ghost.none')}</p></Block>

  const byDarts = config.mode === 'x01' || config.mode === 'clock'
  const average = t(config.mode === 'x01' ? 'ghost.average' : byDarts ? 'ghost.darts' : 'ghost.points', {
    value: fmtDec(ghostAverage(config, ghost.legs), 1),
  })
  return (
    <Field label={t('ghost.which')}>
      <Choices
        ariaLabel={t('ghost.which')}
        columns={2}
        value={ghost.kind}
        onChange={onChange}
        options={rules.kinds.map(({ kind }) => ({ value: kind, label: t(`ghost.${kind}`) }))}
      />
      <p className="strong">{`${t('ghost.legs', { count: ghost.legs.length })}, ${average}`}</p>
      <p className="small muted">{[t('ghost.hint'), byDarts ? null : t('ghost.tie')].filter(Boolean).join(' ')}</p>
    </Field>
  )
}

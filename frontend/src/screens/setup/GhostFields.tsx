import { useState } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../../api/client'
import type { Ghost, GhostKind, GhostLeg, GhostRules } from '../../api/types'
import type { GameConfig } from '../../engine'
import { canHaveGhost, ghostAverage } from '../../match/ghost'
import { errorText, fmtDec } from '../../ui/format'
import { Block, Button, Choices, ErrorState, Field, LoadingState } from '../../ui/primitives'
import { GhostPicker } from './GhostPicker'

/** Which of the own legs the ghost throws, and how good they were. Or why there are none. */
export function GhostFields({
  config,
  rules,
  ghost,
  query,
  onChange,
  onChoose,
}: {
  config: GameConfig
  rules: GhostRules | undefined
  ghost: Ghost | null
  query: UseQueryResult<GhostRules[]>
  onChange: (kind: GhostKind) => void
  onChoose: (legs: GhostLeg[]) => void
}) {
  const { t } = useTranslation()
  const [choosing, setChoosing] = useState(false)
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
  const chosen = ghost.kind === 'chosen'
  return (
    <Field label={t('ghost.which')}>
      <Choices
        ariaLabel={t('ghost.which')}
        columns={2}
        value={ghost.kind}
        onChange={(kind) => (kind === 'chosen' ? setChoosing(true) : onChange(kind))}
        options={[...rules.kinds.map(({ kind }) => kind), 'chosen' as const].map((kind) => ({ value: kind, label: t(`ghost.${kind}`) }))}
      />
      {/* A few of many say nothing about what comes, so at random there is no average. */}
      <p className="strong">
        {ghost.kind === 'random' ? t('ghost.fromLegs', { count: rules.total }) : `${t('ghost.legs', { count: ghost.legs.length })}, ${average}`}
      </p>
      <p className="small muted">
        {[ghost.kind === 'random' ? t('ghost.randomHint') : null, t('ghost.hint'), byDarts ? null : t('ghost.tie')].filter(Boolean).join(' ')}
      </p>
      {chosen ? (
        <Button size="sm" onClick={() => setChoosing(true)}>
          {t('ghost.change')}
        </Button>
      ) : null}
      {choosing ? (
        <GhostPicker
          config={config}
          chosen={chosen ? ghost.legs : []}
          onClose={() => setChoosing(false)}
          onChoose={(legs) => {
            onChoose(legs)
            setChoosing(false)
          }}
        />
      ) : null}
    </Field>
  )
}

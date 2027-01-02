import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../../api/client'
import { api } from '../../api/endpoints'
import type { GhostLeg } from '../../api/types'
import type { GameConfig } from '../../engine'
import { ghostAverage, legKeys } from '../../match/ghost'
import { errorText, fmtDate, fmtDec, fmtInt } from '../../ui/format'
import { Modal } from '../../ui/Modal'
import { programKey } from '../../ui/modes'
import { Button, ErrorState, LoadingState, SegmentedControl } from '../../ui/primitives'

/** As many as the server accepts for one match. */
const MOST = 10

/** All own legs under the rules of the match. They are thrown in the order in which they are chosen. */
export function GhostPicker({
  config,
  chosen,
  onChoose,
  onClose,
}: {
  config: GameConfig
  chosen: readonly GhostLeg[]
  onChoose: (legs: GhostLeg[]) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [sort, setSort] = useState<'recent' | 'best'>('recent')
  const [picked, setPicked] = useState<readonly { key: string; leg: GhostLeg }[]>(() => legKeys(chosen).map((key, i) => ({ key, leg: chosen[i] })))
  const query = useInfiniteQuery({
    queryKey: ['ghost-legs', programKey(config), sort],
    queryFn: ({ pageParam, signal }) => {
      const { format: _format, ...rules } = config
      return api.ghostLegs(rules, sort, pageParam, signal)
    },
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.legs.length, 0)
      return last.legs.length > 0 && loaded < last.total ? loaded : null
    },
    networkMode: 'always',
  })
  const all = query.data?.pages.flatMap((page) => page.legs) ?? []
  const allKeys = legKeys(all)
  const offline = query.error instanceof ApiError && query.error.isTransient

  const figures = (leg: GhostLeg) => {
    const darts = t('ghost.legDarts', { count: leg.darts, value: fmtInt(leg.darts) })
    if (config.mode === 'clock') return [darts, null]
    return config.mode === 'x01' ? [`Ø ${fmtDec(ghostAverage(config, [leg]), 1)}`, darts] : [t('ghost.legPoints', { count: leg.result, value: fmtInt(leg.result) }), null]
  }

  return (
    <Modal
      open
      title={t('ghost.chooseTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={picked.length === 0} onClick={() => onChoose(picked.map(({ leg }) => leg))}>
            {picked.length === 0 ? t('ghost.chooseNone') : t('ghost.chooseDone', { count: picked.length })}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted">{t('ghost.chooseHint', { count: MOST })}</p>
        {/* What was chosen may be further down, or not there any more. */}
        {picked.length > 0 ? (
          <Button size="sm" onClick={() => setPicked([])}>
            {t('ghost.chooseClear')}
          </Button>
        ) : null}
        <SegmentedControl
          full
          ariaLabel={t('ghost.sort')}
          value={sort}
          onChange={setSort}
          options={[{ value: 'recent', label: t('ghost.sortRecent') }, { value: 'best', label: t('ghost.sortBest') }]}
        />
        {query.isPending ? (
          <LoadingState />
        ) : query.isError && all.length === 0 ? (
          <ErrorState message={offline ? t('ghost.chooseOffline') : errorText(query.error)} onRetry={() => void query.refetch()} />
        ) : (
          <>
            <ul className="ghost-legs">
              {all.map((leg, i) => {
                const key = allKeys[i]
                const place = picked.findIndex((one) => one.key === key)
                const [main, more] = figures(leg)
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className="ghost-leg"
                      aria-pressed={place >= 0}
                      disabled={place < 0 && picked.length >= MOST}
                      onClick={() => setPicked(place < 0 ? [...picked, { key, leg }] : picked.filter((one) => one.key !== key))}
                    >
                      <span className="grow">
                        <span>{fmtDate(leg.date)}</span>
                        <span className="small muted truncate">
                          {leg.against.length > 0 ? t('ghost.against', { names: leg.against.join(', ') }) : t('ghost.alone')}
                        </span>
                      </span>
                      <span className="ghost-leg-figures">
                        <span>{main}</span>
                        {more ? <span className="small muted">{more}</span> : null}
                      </span>
                      <span className="ghost-leg-place fig" aria-hidden="true">{place < 0 ? '' : place + 1}</span>
                      {place < 0 ? null : <span className="sr-only">{t('ghost.place', { place: place + 1 })}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
            {query.hasNextPage ? (
              <Button disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                {t('ghost.more')}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  )
}

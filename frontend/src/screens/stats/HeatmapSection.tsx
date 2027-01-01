import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchStats } from '../../engine'
import { Dartboard } from '../../ui/Dartboard'
import { fmtInt, fmtPct, formatDartLabel, formatDoubleLabel, NULL_DISPLAY } from '../../ui/format'
import { Section, SegmentedControl, SelectInput } from '../../ui/primitives'
import { byRing, merged, numberOf, onNumber, RINGS, totalOf, type Darts } from './heat'
import '../StatsScreen.css'

interface Thrown {
  name: string
  darts: Darts
  /** Darts of which only is known that they missed their target. */
  offTarget: number
  doubles: MatchStats['checkout']['doubles']
}

const RING_LABELS = {
  triple: 'stats.ringTriple',
  double: 'stats.ringDouble',
  single: 'stats.ringSingle',
  bull: 'stats.ringBull',
  miss: 'match.miss',
} as const

/** Only given targets were played, so there is no figure for misses. */
const missesUnknown = (p: { offTarget: number; rings: { miss: number } }) => p.offTarget > 0 && p.rings.miss === 0

function OffTarget({ players }: { players: { name: string; offTarget: number }[] }) {
  const { t } = useTranslation()
  return players.map((p, i) =>
    p.offTarget > 0 ? (
      <p key={i} className="small muted heatmap-note">
        {players.length > 1 ? `${p.name}: ` : ''}
        {t('stats.heatmapOffTarget', { count: p.offTarget })}
      </p>
    ) : null,
  )
}

/** Where the darts landed: on the board one player at a time, in the shares below both. */
export function HeatmapSection({ players }: { players: Thrown[] }) {
  const { t } = useTranslation()
  const [shown, setShown] = useState(0)
  const [aim, setAim] = useState<'all' | 'doubles'>('all')
  const [target, setTarget] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const [pointed, setPointed] = useState<string | null>(null)

  if (players.every((p) => totalOf(p.darts) === 0)) {
    return (
      <Section title={t('stats.heatmapTitle')} topic="scoring">
        {players.every((p) => p.offTarget === 0) ? <p className="small muted">{t('stats.heatmapEmpty')}</p> : <OffTarget players={players} />}
      </Section>
    )
  }

  const index = players.length > shown ? shown : 0
  const aimedAt = [...new Set(players.flatMap((p) => p.doubles.map((d) => d.segment)))].sort((a, b) => a - b)
  const atDoubles = aim === 'doubles' && aimedAt.length > 0
  const segment = atDoubles && aimedAt.includes(Number(target)) ? Number(target) : null
  const dartsOf = (p: Thrown) =>
    atDoubles ? merged(p.doubles.filter((d) => segment === null || d.segment === segment).map((d) => d.darts)) : p.darts

  const all = players.map((p) => {
    const darts = dartsOf(p)
    return { name: p.name, darts, total: totalOf(darts), rings: byRing(darts), offTarget: atDoubles ? 0 : p.offTarget }
  })
  const { darts, total } = all[index]
  const ranked = Object.entries(darts).sort((a, b) => b[1] - a[1])
  const code = pointed ?? chosen
  const field = code ?? (ranked.find(([hit]) => hit !== 'M') ?? ranked[0])?.[0] ?? null
  const number = field === null ? null : numberOf(field)
  const share = (count: number, of: number) => fmtPct(of > 0 ? count / of : null)

  return (
    <Section
      title={t('stats.heatmapTitle')}
      topic="scoring"
      className="heatmap-section"
      aside={<span className="small muted">{t('stats.heatmapTotal', { count: total })}</span>}
    >
      <div className="heatmap-controls">
        {players.length > 1 ? (
          <SegmentedControl
            ariaLabel={t('stats.player')}
            value={String(index)}
            onChange={(value) => setShown(Number(value))}
            options={players.map((p, i) => ({ value: String(i), label: p.name }))}
          />
        ) : null}
        {aimedAt.length > 0 ? (
          <SegmentedControl
            ariaLabel={t('stats.heatmapView')}
            value={aim}
            onChange={(value) => {
              setAim(value)
              setChosen(null)
            }}
            options={[
              { value: 'all', label: t('stats.heatmapAll') },
              { value: 'doubles', label: t('stats.heatmapDoubles') },
            ]}
          />
        ) : null}
        {atDoubles ? (
          <SelectInput
            aria-label={t('stats.heatmapTarget')}
            value={segment === null ? '' : String(segment)}
            onChange={(e) => {
              setTarget(e.target.value)
              setChosen(null)
            }}
          >
            <option value="">{t('stats.heatmapAnyDouble')}</option>
            {aimedAt.map((s) => (
              <option key={s} value={s}>
                {t('stats.heatmapAttempts', {
                  label: formatDoubleLabel(s),
                  count: players[index].doubles.find((d) => d.segment === s)?.attempts ?? 0,
                })}
              </option>
            ))}
          </SelectInput>
        ) : null}
      </div>

      <div className="heatmap">
        <div className="heatmap-board">
          <Dartboard
            heatmap={darts}
            tone={index === 0 ? 1 : 2}
            marked={code}
            onSelect={(hit) => setChosen(hit === chosen ? null : hit)}
            onPoint={setPointed}
            onWalk={(hit) => {
              // A mouse that rests on the board must not hide what the keys have chosen.
              setPointed(null)
              setChosen(hit)
            }}
            maxWidth={420}
          />
        </div>
        <div className="heatmap-facts">
          {field !== null ? (
            <div className="heatmap-field" data-testid="heatmap-field">
              {field === 'M' ? <b>{t('match.miss')}</b> : <span className="fig fig-lg">{formatDartLabel(field)}</span>}
              <div>
                <p>
                  {field === 'M' && missesUnknown(all[index])
                    ? NULL_DISPLAY
                    : t('stats.heatmapField', { count: darts[field] ?? 0, share: share(darts[field] ?? 0, total) })}
                </p>
                <p className="small muted">
                  {number === null
                    ? null
                    : t(number === 25 ? 'stats.heatmapBull' : 'stats.heatmapNumber', {
                        number,
                        count: onNumber(darts, number),
                        share: share(onNumber(darts, number), total),
                      })}
                </p>
                <p className="small muted">{code === null ? t('stats.heatmapHint') : null}</p>
              </div>
            </div>
          ) : null}
          <h3 className="heatmap-subtitle">{t('stats.distribution')}</h3>
          <ul>
            {RINGS.map((ring) => (
              <li key={ring} className="ring">
                <span>{t(RING_LABELS[ring])}</span>
                <span className="ring-tracks" aria-hidden="true">
                  {all.map((p, i) => (
                    <span key={i} className="double-track">
                      <span
                        className={i ? 'track-other' : ''}
                        style={{ width: `${p.total > 0 ? (p.rings[ring] / p.total) * 100 : 0}%` }}
                      />
                    </span>
                  ))}
                </span>
                <span className="double-rate">
                  {all.map((p, i) => (
                    <span key={i} className={`ring-rate ${i ? 'stat-other' : ''}`}>
                      {all.length > 1 ? <span className="sr-only">{p.name}: </span> : null}
                      {ring === 'miss' && missesUnknown(p)
                        ? NULL_DISPLAY
                        : `${share(p.rings[ring], p.total)}${all.length > 1 ? '' : ` (${fmtInt(p.rings[ring])})`}`}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <OffTarget players={all} />
        </div>
      </div>

      <div className="sr-only">
        <table>
          <caption>{`${t('stats.heatmapTitle')}, ${all[index].name}`}</caption>
          <thead>
            <tr>
              <th>{t('stats.field')}</th>
              <th>{t('stats.heatmapView')}</th>
              <th>{t('stats.share')}</th>
              <th>{t('stats.wholeNumber')}</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map(([hit, count]) => (
              <tr key={hit}>
                <td>{hit === 'M' ? t('match.miss') : formatDartLabel(hit)}</td>
                <td>{fmtInt(count)}</td>
                <td>{share(count, total)}</td>
                <td>{numberOf(hit) === null ? NULL_DISPLAY : `${fmtInt(onNumber(darts, numberOf(hit)!))}, ${share(onNumber(darts, numberOf(hit)!), total)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

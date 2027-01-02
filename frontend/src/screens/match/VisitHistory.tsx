import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ScoreMeta } from '../../api/types'
import {
  CRICKET_TARGETS,
  hasTargets,
  type DartCode,
  type GameConfig,
  type ModeName,
  type VisitInput,
  type VisitRecord,
} from '../../engine'
import { dartShort, errorText, formatDartLabel } from '../../ui/format'
import { sideDisplayName } from '../../ui/matchHelpers'
import { pointsLabel, visitBalance, visitResult } from '../../ui/modes'
import { Modal } from '../../ui/Modal'
import { Button, Field, Notice, SegmentedControl, TextInput, Toggle } from '../../ui/primitives'
import { DartSlots } from './DartSlots'
import { useVisitDarts } from './useVisitDarts'
import './VisitHistory.css'

/**
 * The visits of a leg, on the scoring screen with the latest round first. One or two sides get a
 * column each, like on a chalkboard: scored and left. More sides become one list.
 */
export function VisitSheet({
  meta,
  visits,
  fromStart = false,
  onSelectVisit,
  fixed,
}: {
  meta: ScoreMeta
  visits: VisitRecord[]
  /** To read it afterwards: from the first round on. */
  fromStart?: boolean
  /** Only where a visit may be corrected. */
  onSelectVisit?: (visit: VisitRecord) => void
  /** Participants whose visits nobody corrects, because nobody entered them. */
  fixed?: { has: (participant: string) => boolean }
}) {
  const { t } = useTranslation()
  const names = new Map(meta.sides.flatMap((s) => s.members.map((m) => [m.id, m.name])))
  const { config } = meta

  if (visits.length === 0) return <p className="visits-empty muted">{t('match.noVisits')}</p>

  const visit = (v: VisitRecord, withName: boolean) => {
    const result = visitResult(config, v)
    const name = names.get(v.participant) ?? '–'
    const content = (
      <>
        {withName ? <span className="visit-name truncate">{name}</span> : null}
        <span className={`visit-result fig ${v.bust ? `tag-danger ${/\d/.test(result) ? '' : 'visit-word'}` : v.finish ? 'tag-green' : ''}`}>{result}</span>
        <span className="visit-darts truncate">{v.darts ? v.darts.map((code) => dartIn(config, code)).join('  ') : null}</span>
        <span className="visit-rest fig">{visitBalance(config, v)}</span>
      </>
    )
    return onSelectVisit && !fixed?.has(v.participant) ? (
      <button
        key={v.eventId}
        type="button"
        className="visit"
        aria-label={[
          `${name}, ${t('match.round', { round: v.round })}: ${result}`,
          v.darts?.map(formatDartLabel).join(' '),
          config.mode === 'cricket' ? null : `${pointsLabel(config)} ${v.after}`,
        ]
          .filter(Boolean)
          .join(', ')}
        onClick={() => onSelectVisit(v)}
      >
        {content}
      </button>
    ) : (
      <div key={v.eventId} className="visit">
        {content}
      </div>
    )
  }

  const rounds = [...new Set(visits.map((v) => v.round))].sort((a, b) => (fromStart ? a - b : b - a))
  const columns = meta.sides.length <= 2
  return (
    <div className={`visits ${columns ? `visits-${meta.sides.length}` : 'visits-list'}`}>
      {meta.sides.length === 2 ? (
        <div className="visits-row visits-names">
          <span className="truncate">{sideDisplayName(meta.sides[0])}</span>
          <span />
          <span className="truncate">{sideDisplayName(meta.sides[1])}</span>
        </div>
      ) : null}
      {rounds.map((round) => {
        const inRound = visits.filter((v) => v.round === round)
        const number = (
          <span key="round" className="visits-round fig" title={t('match.round', { round })}>
            {round}
          </span>
        )
        return (
          <div key={round} className="visits-row">
            {columns
              ? meta.sides.map((_, side) => {
                  const v = inRound.find((x) => x.side === side)
                  return [side === 1 || meta.sides.length === 1 ? number : null, v ? visit(v, meta.sides[side].members.length > 1) : <span key={`empty-${side}`} />]
                })
              : [number, <div key="visits">{(fromStart ? inRound : inRound.toReversed()).map((v) => visit(v, true))}</div>]}
          </div>
        )
      })}
    </div>
  )
}

/** Where a dart had a target, a miss may have landed anywhere. */
const dartIn = (config: GameConfig, code: DartCode) => (code === 'M' && hasTargets(config) ? '–' : dartShort(code))

export function AmendVisitSheet({
  visit,
  playerName,
  mode,
  onClose,
  onSave,
}: {
  visit: VisitRecord | null
  playerName: string
  mode: ModeName
  onClose: () => void
  onSave: (targetEventId: string, input: VisitInput) => void
}) {
  const { t } = useTranslation()

  return (
    <Modal open={visit !== null} title={t('match.amendTitle')} onClose={onClose}>
      {visit ? (
        <AmendForm
          key={visit.eventId}
          visit={visit}
          playerName={playerName}
          mode={mode}
          onClose={onClose}
          onSave={onSave}
        />
      ) : null}
    </Modal>
  )
}

function AmendForm({
  visit,
  playerName,
  mode,
  onClose,
  onSave,
}: {
  visit: VisitRecord
  playerName: string
  mode: ModeName
  onClose: () => void
  onSave: (targetEventId: string, input: VisitInput) => void
}) {
  const { t } = useTranslation()
  // Where every field counts, a visit may also be entered as its sum.
  const withTotal = mode === 'x01' || mode === 'checkout' || mode === 'highscore'
  const countsDown = withTotal && mode !== 'highscore'
  const [kind, setKind] = useState<'total' | 'darts'>(visit.kind)
  const [total, setTotal] = useState(visit.bust ? '' : String(visit.score))
  const [bust, setBust] = useState(visit.bust)
  const [dartsUsed, setDartsUsed] = useState<string>(String(visit.dartsThrown))
  const [attempts, setAttempts] = useState<string>(visit.doubleAttempts === null ? '' : String(visit.doubleAttempts))
  const { darts, at, including, put, choose, takeOut } = useVisitDarts(visit.darts ?? [])
  const full = darts.length >= 3 && at === null
  const [mod, setMod] = useState<'S' | 'D' | 'T'>('S')
  const [error, setError] = useState<string | null>(null)

  const segments = mode === 'cricket' ? [...CRICKET_TARGETS.filter((n) => n !== 25)] : Array.from({ length: 20 }, (_, i) => i + 1)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      if (kind === 'darts') {
        onSave(visit.eventId, {
          participant: visit.participant,
          kind: 'darts',
          darts,
        })
      } else {
        const parsedTotal = bust ? null : Number.parseInt(total, 10)
        const parsedDarts = Number.parseInt(dartsUsed, 10)
        const parsedAttempts = attempts === '' ? null : Number.parseInt(attempts, 10)
        onSave(visit.eventId, {
          participant: visit.participant,
          kind: 'total',
          total: parsedTotal,
          bust: bust || undefined,
          dartsUsed: countsDown && Number.isInteger(parsedDarts) ? parsedDarts : undefined,
          doubleAttempts: countsDown ? parsedAttempts : undefined,
        })
      }
      onClose()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p className="muted">
        {t('match.amendVisitInfo', { leg: visit.leg, round: visit.round, name: playerName })}
      </p>

      {withTotal ? (
        <SegmentedControl
          full
          ariaLabel={t('match.amendTitle')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'total', label: t('match.quickMode') },
            { value: 'darts', label: t('match.detailedMode') },
          ]}
        />
      ) : null}

      {kind === 'total' ? (
        <div className="stack-sm">
          {countsDown ? <Toggle id="amend-bust" label={t('match.bust')} checked={bust} onChange={setBust} /> : null}
          {!bust ? (
            <Field label={t('match.quickMode')} htmlFor="amend-total">
              <TextInput
                id="amend-total"
                type="number"
                inputMode="numeric"
                min={0}
                max={180}
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                required
              />
            </Field>
          ) : null}
          {countsDown ? (
            <div className="grid-2">
              <Field label={t('match.dartsUsed')} htmlFor="amend-darts">
                <TextInput
                  id="amend-darts"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={3}
                  value={dartsUsed}
                  onChange={(e) => setDartsUsed(e.target.value)}
                />
              </Field>
              <Field label={t('match.doubleAttempts')} htmlFor="amend-attempts" hint={t('match.notRecorded')}>
                <TextInput
                  id="amend-attempts"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={3}
                  placeholder="–"
                  value={attempts}
                  onChange={(e) => setAttempts(e.target.value)}
                />
              </Field>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="stack-sm">
          <DartSlots darts={darts} at={at} onChoose={choose} onTakeOut={takeOut} onUndo={() => undefined} />
          <div className="keys keys-three">
            {(['S', 'D', 'T'] as const).map((m) => (
              <button key={m} type="button" className="key key-word key-flat" aria-pressed={mod === m} onClick={() => setMod(m)}>
                {m === 'S' ? t('match.single') : m === 'D' ? t('match.double') : t('match.triple')}
              </button>
            ))}
          </div>
          <div className={`keys ${mode === 'cricket' ? 'keys-three' : 'keys-segments'} ${mod === 'S' ? '' : 'keys-marked'}`}>
            {segments.map((seg) => (
              <button
                key={seg}
                type="button"
                className="key"
                disabled={full}
                onClick={() => put(including(`${mod}${seg}`))}
              >
                {mod === 'S' ? seg : `${mod}${seg}`}
              </button>
            ))}
          </div>
          <div className="keys keys-three">
            {([['SB', t('match.outerBull')], ['DB', t('match.bull')], ['M', t(withTotal || mode === 'cricket' ? 'match.miss' : 'modes.missed')]] as const).map(([code, label]) => (
              <button key={code} type="button" className="key key-word" disabled={full} onClick={() => put(including(code))}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {error ? (
        <Notice tone="danger" role="alert">
          <span>{error}</span>
        </Notice>
      ) : null}

      <div className="form-actions">
        <Button variant="ghost" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" type="submit" disabled={kind === 'darts' && darts.length === 0}>
          {t('match.amendSave')}
        </Button>
      </div>
    </form>
  )
}

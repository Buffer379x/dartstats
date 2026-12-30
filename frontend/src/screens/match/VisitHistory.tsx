import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import {
  CRICKET_TARGETS,
  type DartCode,
  type MatchState,
  type VisitInput,
  type VisitRecord,
} from '../../engine'
import { errorText, formatDartLabel } from '../../ui/format'
import { Modal } from '../../ui/Modal'
import { Badge, Button, Field, SegmentedControl, TextInput, Toggle } from '../../ui/primitives'

export function VisitHistoryList({
  meta,
  state,
  canAmend,
  onSelectVisit,
}: {
  meta: MatchMeta
  state: MatchState
  canAmend: boolean
  onSelectVisit?: (visit: VisitRecord) => void
}) {
  const { t } = useTranslation()
  const names = new Map<string, string>()
  for (const s of meta.sides) {
    for (const m of s.members) names.set(m.id, m.name)
  }

  const currentLegVisits = state.visits
    .filter((v) => v.set === state.set && v.leg === state.leg)
    .slice()
    .reverse()

  const list = currentLegVisits.length > 0 ? currentLegVisits : state.visits.slice(-20).reverse()

  return (
    <div className="history-panel">
      <div className="history-panel-head">
        <span>{t('match.history')}</span>
        {canAmend && list.length > 0 ? <span>{t('match.tapToAmend')}</span> : null}
      </div>
      {list.length === 0 ? (
        <div style={{ padding: 'var(--sp-4)', textAlign: 'center' }} className="muted">
          {t('match.noVisits')}
        </div>
      ) : (
        <div>
          {list.map((v) => {
            const playerName = names.get(v.participant) ?? '–'
            const detail = v.darts ? v.darts.map(formatDartLabel).join(' · ') : null
            const scoreLabel =
              v.bust
                ? t('match.bust')
                : meta.config.mode === 'cricket'
                  ? `${v.marks ?? 0} M${v.score > 0 ? ` (+${v.score})` : ''}`
                  : String(v.score)

            const content = (
              <>
                <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
                      L{v.leg}·R{v.round}
                    </span>
                    <span className="truncate" style={{ fontWeight: 600 }}>
                      {playerName}
                    </span>
                  </div>
                  {detail ? (
                    <span className="muted tabular" style={{ fontSize: 'var(--text-xs)' }}>
                      {detail}
                    </span>
                  ) : null}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {v.checkout !== null ? (
                    <Badge tone="primary">{t('history.checkoutTag', { value: v.checkout })}</Badge>
                  ) : v.bust ? (
                    <Badge tone="danger">{t('history.bustTag')}</Badge>
                  ) : null}
                  <span className="tabular" style={{ fontWeight: 700 }}>
                    {scoreLabel}
                  </span>
                </div>
              </>
            )

            return canAmend && onSelectVisit ? (
              <button key={v.eventId} type="button" className="visit-row" onClick={() => onSelectVisit(v)}>
                {content}
              </button>
            ) : (
              <div key={v.eventId} className="visit-row">
                {content}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function AmendVisitSheet({
  visit,
  playerName,
  mode,
  onClose,
  onSave,
}: {
  visit: VisitRecord | null
  playerName: string
  mode: 'x01' | 'cricket'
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
  mode: 'x01' | 'cricket'
  onClose: () => void
  onSave: (targetEventId: string, input: VisitInput) => void
}) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<'total' | 'darts'>(mode === 'cricket' ? 'darts' : visit.kind)
  const [total, setTotal] = useState(visit.bust ? '' : String(visit.score))
  const [bust, setBust] = useState(visit.bust)
  const [dartsUsed, setDartsUsed] = useState<string>(String(visit.dartsThrown))
  const [attempts, setAttempts] = useState<string>(visit.doubleAttempts === null ? '' : String(visit.doubleAttempts))
  const [darts, setDarts] = useState<DartCode[]>(visit.darts ?? [])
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
          dartsUsed: Number.isInteger(parsedDarts) ? parsedDarts : undefined,
          doubleAttempts: parsedAttempts,
        })
      }
      onClose()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
        {t('match.amendVisitInfo', { leg: visit.leg, round: visit.round, name: playerName })}
      </p>

      {mode === 'x01' ? (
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
          <Toggle id="amend-bust" label={t('match.bust')} checked={bust} onChange={setBust} />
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
        </div>
      ) : (
        <div className="stack-sm">
          <div className="dart-slots" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {[0, 1, 2].map((idx) => (
              <button
                key={idx}
                type="button"
                className={`dart-slot ${darts[idx] ? 'filled' : ''}`}
                disabled={!darts[idx]}
                onClick={() => setDarts((prev) => prev.filter((_, i) => i !== idx))}
              >
                {darts[idx] ? formatDartLabel(darts[idx]) : '–'}
              </button>
            ))}
          </div>
          <div className="mod-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {(['S', 'D', 'T'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className="mod-btn"
                aria-pressed={mod === m}
                onClick={() => setMod(m)}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="detailed-grid" style={{ gridTemplateColumns: mode === 'cricket' ? 'repeat(3, 1fr)' : 'repeat(5, 1fr)' }}>
            {segments.map((seg) => (
              <button
                key={seg}
                type="button"
                className="seg-key"
                disabled={darts.length >= 3}
                onClick={() => setDarts((prev) => [...prev, `${mod}${seg}`])}
              >
                {mod === 'S' ? seg : `${mod}${seg}`}
              </button>
            ))}
          </div>
          <div className="grid-2" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
            <button type="button" className="seg-key seg-key-accent" disabled={darts.length >= 3} onClick={() => setDarts((prev) => [...prev, 'SB'])}>
              25
            </button>
            <button type="button" className="seg-key seg-key-accent" disabled={darts.length >= 3} onClick={() => setDarts((prev) => [...prev, 'DB'])}>
              Bull
            </button>
            <button type="button" className="seg-key seg-key-accent" disabled={darts.length >= 3} onClick={() => setDarts((prev) => [...prev, 'M'])}>
              Miss
            </button>
          </div>
        </div>
      )}

      {error ? (
        <div className="notice notice-danger" role="alert">
          <span>{error}</span>
        </div>
      ) : null}

      <div className="row" style={{ justifyContent: 'flex-end' }}>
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

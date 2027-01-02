import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api } from '../api/endpoints'
import type { Equipment } from '../api/types'
import { equipmentKey, useEquipment } from '../app/equipment'
import { useMe, useSession } from '../app/session'
import i18n from '../i18n'
import { dayOf, dayStart } from '../ui/dates'
import { errorText, fmtDate, fmtDec, fmtInt, fmtPct } from '../ui/format'
import { IconChevronRight } from '../ui/icons'
import { Modal } from '../ui/Modal'
import { DateField } from '../ui/DateField'
import { PageHeader } from '../ui/PageHeader'
import { Block, Button, EmptyState, ErrorState, Field, LoadingState, OfflineBanner, OutcomeTag, Section, TextInput, Toggle } from '../ui/primitives'
import { useToast } from '../ui/Toast'
import './EquipmentScreen.css'

/** The darts of the signed-in player: which are in use, and with which ones it goes better. */
export function EquipmentScreen() {
  const { t } = useTranslation()
  const { state } = useSession()
  const offline = state.status === 'ready' && state.offline
  const query = useEquipment(!offline)
  const [edited, setEdited] = useState<string | null>(null)
  const list = query.data ?? []
  const played = list.filter((e) => e.figures.matches > 0)
  const add = (
    <Button variant="primary" disabled={offline} onClick={() => setEdited(crypto.randomUUID())}>
      {t('equipment.add')}
    </Button>
  )

  return (
    <div className="page">
      <PageHeader title={t('equipment.title')} back="/profile">{list.length > 0 ? add : null}</PageHeader>
      {offline ? <OfflineBanner message={t('equipment.needsConnection')} /> : null}
      {query.isLoading ? (
        <LoadingState />
      ) : query.isError && !query.data ? (
        <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
      ) : list.length === 0 ? (
        offline ? null : <EmptyState title={t('equipment.emptyTitle')} description={t('equipment.emptyDesc')} action={add} />
      ) : (
        <>
          <Section title={t('equipment.sets')}>
            <Block className="block-rows">
              {list.map((e) => (
                <button key={e.id} type="button" className="menu-row equipment-row" disabled={offline} onClick={() => setEdited(e.id)}>
                  <span>
                    <span className="strong">{e.name}</span>
                    <span className="small muted">{partsOf(e).join(', ')}</span>
                  </span>
                  {e.active ? <OutcomeTag outcome="won">{t('equipment.inUseNow')}</OutcomeTag> : null}
                  <IconChevronRight size={18} />
                </button>
              ))}
            </Block>
          </Section>
          {played.length > 0 ? (
            <Section title={t('equipment.compare')} topic="scoring">
              <div className="table-wrap" role="region" aria-label={t('equipment.compare')} tabIndex={0}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('equipment.set')}</th>
                      <th className="num">{t('equipment.matches')}</th>
                      <th className="num">{t('stats.average')}</th>
                      <th className="num">{t('stats.first9')}</th>
                      <th className="num">{t('stats.checkoutRate')}</th>
                      <th className="num">180</th>
                    </tr>
                  </thead>
                  <tbody>
                    {played.map(({ id, name, figures: f }) => (
                      <tr key={id}>
                        <td className="strong">{name}</td>
                        <td className="num">{fmtInt(f.matches)}</td>
                        <td className="num">{fmtDec(f.average, 2)}</td>
                        <td className="num">{fmtDec(f.first9, 2)}</td>
                        <td className="num">{f.checkoutAttempts > 0 ? `${fmtPct(f.checkoutHits / f.checkoutAttempts)} (${f.checkoutHits}/${f.checkoutAttempts})` : fmtPct(null)}</td>
                        <td className="num">{f.darts > 0 ? fmtInt(f.count180) : fmtInt(null)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="small muted">{t('equipment.compareHint')}</p>
            </Section>
          ) : null}
        </>
      )}
      {edited ? <EquipmentDialog key={edited} id={edited} known={list.find((e) => e.id === edited)} onClose={() => setEdited(null)} /> : null}
    </div>
  )
}

const partsOf = (e: Equipment): string[] =>
  [e.weight === null ? null : i18n.t('equipment.grams', { weight: fmtDec(e.weight, 1) }), e.barrel, e.shaft, e.flight].filter((part) => part !== null)

/** "22,5" as well as "22.5". undefined: not a weight. */
function weightOf(text: string): number | null | undefined {
  const clean = text.trim().replace(',', '.')
  if (!clean) return null
  const weight = Number(clean)
  return /^\d{1,2}(\.\d)?$/.test(clean) && weight >= 1 && weight <= 60 ? weight : undefined
}

function EquipmentDialog({ id, known, onClose }: { id: string; known?: Equipment; onClose: () => void }) {
  const { t } = useTranslation()
  const me = useMe()
  const queries = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState(known?.name ?? '')
  const [parts, setParts] = useState({ barrel: known?.barrel ?? '', shaft: known?.shaft ?? '', flight: known?.flight ?? '' })
  const [weight, setWeight] = useState(known?.weight == null ? '' : fmtDec(known.weight, 1))
  const [use, setUse] = useState(true)
  // In use since this moment. A day that is chosen counts from its beginning, so the same day can still be a change.
  const from = known?.active ? new Date(known.uses.at(-1)!.from) : null
  const used = from && dayOf(from)
  const [since, setSince] = useState(() => used ?? dayOf(new Date()))
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const grams = weightOf(weight)
  const today = dayOf(new Date())

  /** Every answer is the whole list: one change can move the times of the others. */
  const act = async (change: () => Promise<Equipment[]>, close = true) => {
    setBusy(true)
    try {
      const list = await change()
      // An answer still under way is from before.
      await queries.cancelQueries({ queryKey: equipmentKey(me.id) })
      queries.setQueryData(equipmentKey(me.id), list)
      void queries.invalidateQueries({ queryKey: ['stats'] })
      toast.show(t('common.saved'), 'primary')
      if (close) onClose()
    } catch (err) {
      toast.show(errorText(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || grams === undefined) return
    const text = (value: string) => value.trim() || null
    void act(async () => {
      const list = await api.saveEquipment(id, { name: name.trim(), barrel: text(parts.barrel), shaft: text(parts.shaft), flight: text(parts.flight), weight: grams })
      return known || !use ? list : api.useEquipment(id, new Date().toISOString())
    })
  }

  if (deleting) {
    return (
      <Modal
        open
        title={t('equipment.deleteTitle')}
        onClose={() => setDeleting(false)}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setDeleting(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" disabled={busy} onClick={() => void act(() => api.deleteEquipment(id))}>{t('common.delete')}</Button>
          </>
        }
      >
        <p className="muted">{t('equipment.deleteDesc')}</p>
      </Modal>
    )
  }

  return (
    <Modal open title={t(known ? 'equipment.edit' : 'equipment.add')} onClose={onClose}>
      <div className="stack">
        <form className="stack" onSubmit={save}>
          <Field label={t('equipment.name')} htmlFor="equipment-name">
            <TextInput id="equipment-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid-2">
            <Field label={t('equipment.weight')} htmlFor="equipment-weight" error={grams === undefined ? t('equipment.weightInvalid') : null}>
              <TextInput id="equipment-weight" inputMode="decimal" maxLength={4} value={weight} onChange={(e) => setWeight(e.target.value)} />
            </Field>
            {(['barrel', 'shaft', 'flight'] as const).map((part) => (
              <Field key={part} label={t(`equipment.${part}`)} htmlFor={`equipment-${part}`}>
                <TextInput id={`equipment-${part}`} maxLength={100} value={parts[part]} onChange={(e) => setParts((prev) => ({ ...prev, [part]: e.target.value }))} />
              </Field>
            ))}
          </div>
          {known ? null : <Toggle id="equipment-use" label={t('equipment.useNow')} checked={use} onChange={setUse} />}
          <Button type="submit" variant="primary" size="lg" full disabled={busy || !name.trim() || grams === undefined}>
            {t('common.save')}
          </Button>
        </form>
        {known ? (
          <>
            <Section title={known.active ? t('equipment.inUse', { date: fmtDate(known.uses.at(-1)!.from) }) : t('equipment.notInUse')}>
              <div className="stack">
                <Field label={t('equipment.since')} htmlFor="equipment-since" hint={t('equipment.sinceHint')}>
                  <DateField id="equipment-since" label={t('equipment.since')} max={today} value={since} onChange={setSince} />
                </Field>
                <div className="grid-2">
                  <Button disabled={busy || from?.getTime() === Date.parse(dayStart(since))} onClick={() => void act(() => api.useEquipment(id, dayStart(since)))}>
                    {t('equipment.apply')}
                  </Button>
                  <Button disabled={busy} onClick={() => void act(() => api.useEquipment(id, new Date().toISOString(), !known.active))}>
                    {t(known.active ? 'equipment.stop' : 'equipment.useNow')}
                  </Button>
                </div>
              </div>
            </Section>
            <Block className="block-rows">
              {known.figures.matches > 0 ? (
                <Link to={`/stats?equipment=${id}`} className="nav-row">
                  <span className="grow">{t('equipment.stats')}</span>
                  <IconChevronRight size={18} />
                </Link>
              ) : null}
              <button type="button" className="menu-row menu-row-danger" disabled={busy} onClick={() => setDeleting(true)}>
                {t('common.delete')}
              </button>
            </Block>
          </>
        ) : null}
      </div>
    </Modal>
  )
}

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import type { MatchMeta } from '../../api/types'
import { replay, type GameConfig, type MatchEvent, type VisitInput } from '../../engine'
import { ToastProvider } from '../../ui/Toast'
import { CricketInput } from './CricketView'
import { DetailedInput } from './DetailedInput'
import { QuickKeypad } from './QuickKeypad'
import { endingOf } from './visitLogic'

const x01 = { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 2, sets: 1 } } as const
const metaOf = (config: GameConfig, names = ['ada', 'ben']) => ({
  config, sides: names.map((id) => ({ name: null, members: [{ id, playerId: id, name: id, type: 'user', consent: 'accepted' }] })),
}) as unknown as MatchMeta
const common = { participant: 'ada', canUndo: true, onUndo: vi.fn(), onBoard: false as const, onSwitch: vi.fn() }
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const done = () => screen.findByRole('button', { name: 'Fertig' })
const enabled = async () => vi.waitFor(async () => expect(await done()).toBeEnabled())

beforeEach(async () => {
  await i18n.changeLanguage('de')
  common.onUndo.mockClear()
})
afterEach(cleanup)

it('waits with a complete visit until it is confirmed', async () => {
  const onCommit = vi.fn()
  const onPreviewChange = vi.fn()
  render(<ToastProvider><DetailedInput {...common} before={100} opened config={x01} confirm={() => null} onCommit={onCommit} onPreviewChange={onPreviewChange} /></ToastProvider>)
  for (const dart of ['20', '19', '18']) await press(dart)
  expect(onCommit).not.toHaveBeenCalled()
  // The last touch was meant for the dart.
  expect(await done()).toBeDisabled()
  expect(screen.getByText('Rest').textContent).toBe('Rest 43')
  // Nothing more to throw at, whatever is left.
  expect(onPreviewChange).toHaveBeenLastCalledWith(43, 0, true)
  // A fourth dart changes nothing, taking back does.
  await userEvent.keyboard('5{Enter}')
  expect(onCommit).not.toHaveBeenCalled()
  await press('Rückgängig')
  expect(screen.queryByRole('button', { name: 'Fertig' })).toBeNull()
  expect(common.onUndo).not.toHaveBeenCalled()
  await press('17')
  await enabled()
  await press('Fertig')
  expect(onCommit).toHaveBeenCalledExactlyOnceWith({ participant: 'ada', kind: 'darts', darts: ['S20', 'S19', 'S17'] })
})

it('asks before a bust and before the end, and not without being told to', async () => {
  const onCommit = vi.fn()
  const input = (confirm?: () => 'match') => <ToastProvider><DetailedInput {...common} before={20} opened config={x01} confirm={confirm} onCommit={onCommit} /></ToastProvider>
  const { rerender } = render(input(() => 'match'))
  await press('19')
  expect(await screen.findByText('Bust')).toBeInTheDocument()
  await userEvent.keyboard('{Backspace}')
  await press('Double')
  await press('D10')
  expect(await screen.findByText('Damit ist das Match beendet.')).toBeInTheDocument()
  await userEvent.keyboard('{Backspace}')
  rerender(input())
  await press('Double')
  await press('D10')
  expect(onCommit).toHaveBeenCalledExactlyOnceWith({ participant: 'ada', kind: 'darts', darts: ['D10'] })
})

it('takes a preset as typed and asks before a bust where sums are entered', async () => {
  const onCommit = vi.fn()
  render(<QuickKeypad {...common} before={501} opened config={x01} confirm={() => null} onCommit={onCommit} />)
  await press('100')
  expect(onCommit).not.toHaveBeenCalled()
  expect(screen.getByTestId('quick-display')).toHaveTextContent('100')
  await press('OK')
  expect(onCommit).toHaveBeenLastCalledWith({ participant: 'ada', kind: 'total', total: 100, bust: undefined })
  await press('Bust')
  expect(onCommit).toHaveBeenCalledTimes(1)
  // With the keyboard: nothing that is covered, and Enter does what the chosen button says.
  expect(screen.getByText('OK').closest('[inert]')).not.toBeNull()
  await vi.waitFor(async () => expect(await done()).toBeEnabled())
  screen.getByRole('button', { name: 'Zurück' }).focus()
  await userEvent.keyboard('{Enter}')
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(screen.getByText('OK').closest('[inert]')).toBeNull()
  await press('Bust')
  await enabled()
  await press('Fertig')
  expect(onCommit).toHaveBeenLastCalledWith({ participant: 'ada', kind: 'total', total: null, bust: true })
})

it('knows what a visit ends in every mode', async () => {
  const sides = (meta: MatchMeta) => meta.sides.map((s) => ({ members: s.members.map((m) => m.id) }))
  const ending = (meta: MatchMeta, before: VisitInput[], visit: VisitInput) => {
    const events = before.map((payload, i) => ({ id: String(i), type: 'visit', payload }) as MatchEvent)
    return endingOf(meta, events, replay(meta.config, sides(meta), events), visit)
  }
  const darts = (participant: string, ...codes: string[]) => ({ participant, kind: 'darts', darts: codes }) as VisitInput
  const short = { ...x01, start: 101 }
  const won = darts('ada', 'T20', 'S1', 'D20')
  expect(ending(metaOf(short), [], darts('ada', 'T20', 'S1', 'S20'))).toBeNull()
  expect(ending(metaOf(short), [], won)).toBe('leg')
  expect(ending(metaOf({ ...short, format: { type: 'first_to', legs: 1, sets: 1 } }), [], won)).toBe('match')
  expect(ending(metaOf({ ...short, format: { type: 'first_to', legs: 1, sets: 1 } }, ['ada']), [], won)).toBe('last')

  const cricket = metaOf({ mode: 'cricket', variant: 'standard', format: { type: 'first_to', legs: 1, sets: 1 } } as GameConfig)
  const onCommit = vi.fn()
  render(<CricketInput {...common} meta={cricket} events={[]} confirm={() => null} onCommit={onCommit} />)
  for (const dart of ['T20', 'T19', 'T18']) await press(dart)
  expect(onCommit).not.toHaveBeenCalled()
  await enabled()
  await userEvent.keyboard('{Enter}')
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(darts('ada', 'T20', 'T19', 'T18'))
})

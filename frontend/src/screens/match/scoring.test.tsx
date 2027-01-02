import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import i18n from '../../i18n'
import type { DartCode, X01Config } from '../../engine'
import { DetailedInput } from './DetailedInput'
import { QuickKeypad } from './QuickKeypad'
import { evaluateQuickTotal, getQuickVisitPrompt, shortcutKeys } from './visitLogic'
import { NewMatchScreen } from '../NewMatchScreen'
import { ToastProvider } from '../../ui/Toast'


const x01Double: X01Config = {
  mode: 'x01',
  start: 501,
  in: 'straight',
  out: 'double',
  format: { type: 'first_to', legs: 3, sets: 1 },
}

beforeEach(async () => {
  await i18n.changeLanguage('de')
})

describe('darts and attempts sheet logic', () => {
  it('does not open sheet for ordinary visits far from checkout', () => {
    const prompt = getQuickVisitPrompt(501, true, 60, false, x01Double)
    expect(prompt.needsSheet).toBe(false)
    expect(prompt.askDarts).toBe(false)
    expect(prompt.askAttempts).toBe(false)
  })

  it('asks darts used and double attempts for a 1-dart checkout like 40', () => {
    const prompt = getQuickVisitPrompt(40, true, 40, false, x01Double)
    expect(prompt.needsSheet).toBe(true)
    expect(prompt.isFinish).toBe(true)
    expect(prompt.minDarts).toBe(1)
    expect(prompt.askDarts).toBe(true)
    expect(prompt.askAttempts).toBe(true)
  })

  it('does not ask darts used for a 3-dart-only checkout like 170, but asks double attempts', () => {
    const prompt = getQuickVisitPrompt(170, true, 170, false, x01Double)
    expect(prompt.minDarts).toBe(3)
    expect(prompt.askDarts).toBe(false)
    expect(prompt.askAttempts).toBe(true)
    expect(prompt.needsSheet).toBe(true)
  })

  it('asks double attempts when remaining drops to double range', () => {
    const prompt = getQuickVisitPrompt(60, true, 20, false, x01Double)
    expect(prompt.askDarts).toBe(false)
    expect(prompt.askAttempts).toBe(true)
    expect(prompt.needsSheet).toBe(true)
  })

  it('flags impossible totals like 163 immediately', () => {
    const res = evaluateQuickTotal(501, true, 163, x01Double)
    expect(res.valid).toBe(false)
    expect(res.reason).toBe('impossible_total')
  })
})

describe('QuickKeypad', () => {
  it('commits normal score immediately and rejects impossible totals', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    const onUndo = vi.fn()

    render(
      <QuickKeypad
        participant="p1"
        before={501}
        opened
        config={x01Double}
        canUndo
        onCommit={onCommit}
        onUndo={onUndo}
      />,
    )

    // Enter impossible total 163
    await user.click(screen.getByRole('button', { name: '1' }))
    await user.click(screen.getByRole('button', { name: '6' }))
    await user.click(screen.getByRole('button', { name: '3' }))
    expect(screen.getByText('Nicht möglich')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'OK' })).toBeDisabled()

    // Clear and enter 100 via preset
    await user.click(screen.getByRole('button', { name: '100' }))
    expect(onCommit).toHaveBeenCalledWith({
      participant: 'p1',
      kind: 'total',
      total: 100,
      bust: undefined,
    })
  })

  it('opens compact details sheet on checkout and supports "Nicht erfasst" (null)', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()

    render(
      <QuickKeypad
        participant="p1"
        before={40}
        opened
        config={x01Double}
        canUndo={false}
        onCommit={onCommit}
        onUndo={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: '4' }))
    await user.click(screen.getByRole('button', { name: '0' }))
    await user.click(screen.getByRole('button', { name: 'OK' }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    // Select 2 darts used and "Nicht erfasst" for double attempts
    const dartsGroup = screen.getByRole('group', { name: 'Geworfene Darts' })
    await user.click(dartsGroup.querySelectorAll('button')[1]) // 2 darts
    await user.click(screen.getByRole('button', { name: 'Nicht erfasst' }))
    await user.click(screen.getByRole('button', { name: 'Bestätigen' }))

    expect(onCommit).toHaveBeenCalledWith({
      participant: 'p1',
      kind: 'total',
      total: 40,
      bust: undefined,
      dartsUsed: 2,
      doubleAttempts: null,
    })
  })
})

describe('DetailedInput', () => {
  it('supports modifiers, single-dart removal, and auto-commits on 3rd dart or finish', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()

    render(
      <DetailedInput onBoard={false} onSwitch={vi.fn()}
        participant="p1"
        before={40}
        opened
        config={x01Double}
        canUndo={false}
        onCommit={onCommit}
        onUndo={vi.fn()}
      />,
      { wrapper: ToastProvider },
    )

    // Throw S10, then remove it, then finish with D20 on first dart (auto-commits without padding)
    await user.click(screen.getByRole('button', { name: '10' }))
    const removeBtn = screen.getByRole('button', { name: /Dart entfernen S10/ })
    await user.click(removeBtn)

    await user.click(screen.getByRole('button', { name: 'Double' }))
    await user.click(screen.getByRole('button', { name: 'D20' }))

    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith({
      participant: 'p1',
      kind: 'darts',
      darts: ['D20'],
    })
  })

  it('auto-commits after 3 normal darts', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()

    render(
      <DetailedInput onBoard={false} onSwitch={vi.fn()}
        participant="p1"
        before={501}
        opened
        config={x01Double}
        canUndo={false}
        onCommit={onCommit}
        onUndo={vi.fn()}
      />,
      { wrapper: ToastProvider },
    )

    await user.click(screen.getByRole('button', { name: 'Triple' }))
    await user.click(screen.getByRole('button', { name: 'T20' }))
    await user.click(screen.getByRole('button', { name: '20' }))
    await user.click(screen.getByRole('button', { name: 'Miss' }))

    expect(onCommit).toHaveBeenCalledWith({
      participant: 'p1',
      kind: 'darts',
      darts: ['T20', 'S20', 'M'],
    })
  })

  it('takes back dart by dart before it touches the previous visit', async () => {
    const user = userEvent.setup()
    const onUndo = vi.fn()
    render(
      <DetailedInput onBoard={false} onSwitch={vi.fn()} participant="p1" before={501} opened config={x01Double} canUndo onCommit={vi.fn()} onUndo={onUndo} />,
      { wrapper: ToastProvider },
    )
    await user.click(screen.getByRole('button', { name: '5' }))
    await user.click(screen.getByRole('button', { name: 'Rückgängig' }))
    expect(screen.queryByRole('button', { name: /Dart entfernen/ })).toBeNull()
    await user.keyboard('t20')
    await user.click(screen.getByRole('button', { name: 'Rückgängig' }))
    expect(onUndo).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Rückgängig' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
  })

  it('refuses typed fields that are not on the board', async () => {
    const user = userEvent.setup()
    const onCommit = vi.fn()
    render(
      <DetailedInput onBoard={false} onSwitch={vi.fn()} participant="p1" before={501} opened config={x01Double} canUndo={false} onCommit={onCommit} onUndo={vi.fn()} />,
      { wrapper: ToastProvider },
    )
    await user.keyboard('120{Enter}t25{Enter}')
    expect(screen.queryByRole('button', { name: /Dart entfernen/ })).toBeNull()
    await user.keyboard('t20{Enter}20{Enter}50{Enter}')
    expect(onCommit).toHaveBeenCalledWith({ participant: 'p1', kind: 'darts', darts: ['T20', 'S20', 'DB'] })
  })
})

describe('shortcutKeys', () => {
  const codes = (route: DartCode[], before?: DartCode[]) =>
    shortcutKeys(route, before).map((code) => (route.includes(code) ? `${code}*` : code)).join(' ')
  it('keeps the trebles in place and brings the rest of the way out in from the right', () => {
    expect(codes([])).toBe('T20 T19 T18')
    expect(codes(['T20', 'T20', 'D20'])).toBe('T20* T19 D20*')
    expect(codes(['T19', 'D12'])).toBe('T20 T19* D12*')
    expect(codes(['T18', 'D16'])).toBe('T20 D16* T18*')
    expect(codes(['S1', 'S17', 'D16'])).toBe('S1* S17* D16*')
  })
  it('leaves a field where it was when the way out gets shorter or changes', () => {
    expect(codes(['D16'], ['T20', 'D16', 'T18'])).toBe('T20 D16* T18')
    expect(codes(['S10', 'D20'], ['T20', 'D16', 'T18'])).toBe('T20 D20* S10*')
    expect(codes([], ['S1', 'S17', 'D16'])).toBe('T20 T19 T18')
  })
})

vi.mock('../../app/session', () => ({
  useMe: () => ({
    id: 1,
    username: 'ada',
    role: 'admin',
    playerId: 'p-ada',
    name: 'Ada',
    settings: {
      locale: 'de',
      theme: 'dark',
      consentMode: 'auto',
      statsVisibility: 'members',
      preferredDoubles: [20, 16],
      inputMode: 'quick',
    },
  }),
  useSession: () => ({ state: { status: 'ready', offline: false } }),
}))

vi.mock('../../app/ghosts', () => ({ useGhosts: () => ({ isLoading: false, isError: false, data: [] }) }))

vi.mock('../../app/players', () => ({
  usePlayers: () => ({
    isLoading: false,
    isError: false,
    data: [
      { id: 'p-ada', name: 'Ada', userId: 1, type: 'user', isMe: true, canManage: false, archived: false },
      { id: 'p-ben', name: 'Ben', userId: 2, type: 'user', isMe: false, canManage: false, archived: false },
      { id: 'p-cleo', name: 'Cleo', userId: null, type: 'guest', isMe: false, canManage: true, archived: false },
    ],
  }),
  useCreateGuest: () => vi.fn(),
}))

describe('NewMatchScreen validation', () => {
  it('survives a reset of the teams while the last one was being filled', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ToastProvider>
            <NewMatchScreen />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const teams = await screen.findByRole('switch', { name: 'In Teams spielen' })
    await user.click(teams)
    await user.click(screen.getByRole('button', { name: 'Anzahl der Teams +' }))
    await user.click(screen.getByRole('button', { name: 'Ada' }))
    await user.click(teams)
    await user.click(teams)
    expect(screen.getByText('Hinzufügen zu Team 1')).toBeInTheDocument()
  })

  it('disables Best of when more than 2 sides are selected and validates custom start', async () => {
    const user = userEvent.setup()
    localStorage.clear()
    const qc = new QueryClient()

    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <MemoryRouter>
            <NewMatchScreen />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    )

    // Add Ben and Cleo -> 3 sides -> Best of must be disabled
    await user.click(await screen.findByRole('button', { name: /Ben/ }))
    await user.click(screen.getByRole('button', { name: /Cleo/ }))
    expect(screen.getByRole('button', { name: 'Best of' })).toBeDisabled()

    // Switch to custom X01 and enter invalid start value 1
    await user.click(screen.getByRole('button', { name: 'X01' }))
    const startInput = screen.getByLabelText('Startwert')
    await user.clear(startInput)
    await user.type(startInput, '1')

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Match starten' })).toBeDisabled()
    })
  })
})

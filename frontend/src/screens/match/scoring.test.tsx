import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import i18n from '../../i18n'
import type { X01Config } from '../../engine'
import { DetailedInput } from './DetailedInput'
import { QuickKeypad } from './QuickKeypad'
import { evaluateQuickTotal, getQuickVisitPrompt } from './visitLogic'
import { NewMatchScreen } from '../NewMatchScreen'
import { ToastProvider } from '../../ui/Toast'

afterEach(cleanup)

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
      <DetailedInput
        participant="p1"
        before={40}
        opened
        config={x01Double}
        canUndo={false}
        onCommit={onCommit}
        onUndo={vi.fn()}
      />,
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
      <DetailedInput
        participant="p1"
        before={501}
        opened
        config={x01Double}
        canUndo={false}
        onCommit={onCommit}
        onUndo={vi.fn()}
      />,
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

vi.mock('../../app/players', () => ({
  usePlayers: () => ({
    isLoading: false,
    isError: false,
    data: [
      { id: 'p-ada', name: 'Ada', type: 'user', isMe: true, canManage: false, archived: false },
      { id: 'p-ben', name: 'Ben', type: 'user', isMe: false, canManage: false, archived: false },
      { id: 'p-cleo', name: 'Cleo', type: 'guest', isMe: false, canManage: true, archived: false },
    ],
  }),
  useCreateGuest: () => vi.fn(),
}))

describe('NewMatchScreen validation', () => {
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
    await user.click(screen.getByRole('button', { name: /Ben/ }))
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

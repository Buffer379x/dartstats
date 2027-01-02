import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import type { GhostLeg, GhostRules, LastMatch } from '../../api/types'
import type { GameConfig } from '../../engine'
import { GHOST_ID } from '../../match/bots'
import * as vault from '../../offline/vault'
import { ToastProvider } from '../../ui/Toast'
import { NewMatchScreen } from '../NewMatchScreen'

const mocks = vi.hoisted(() => ({
  api: { ghosts: vi.fn(), ghostLegs: vi.fn(), lastMatch: vi.fn() },
  startMatch: vi.fn<(input: unknown) => Promise<string>>(() => Promise.resolve('m')),
}))
vi.mock('../../api/endpoints', () => ({ api: mocks.api }))
vi.mock('../../app/session', () => ({
  useMe: () => ({ id: 1, name: 'Ada', playerId: 'p-ada', settings: { lastSetupMinutes: 30 } }),
  useSession: () => ({ state: { status: 'ready', offline: false } }),
}))
vi.mock('../../app/players', () => ({
  usePlayers: () => ({ data: [{ id: 'p-ada', name: 'Ada', userId: 1, type: 'user', isMe: true, canManage: true, archived: false }] }),
  useCreateGuest: () => vi.fn(),
}))
vi.mock('../../match/startMatch', () => ({ startMatch: mocks.startMatch, drawn: (config: GameConfig) => config }))

const config: GameConfig = { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 3, sets: 1 } }
const { format: _format, ...rules } = config
const leg = (day: number, darts: number): GhostLeg => ({ date: `2026-12-${day}T10:00:00.000Z`, result: darts, darts, visits: [{ kind: 'total', total: day }] })
const legs = Array.from({ length: 12 }, (_, i) => leg(30 - i, 20 + i))
const own: GhostRules = { config: rules as GhostRules['config'], kinds: [{ kind: 'random', legs: [0, 1] }, { kind: 'best', legs: [0] }], legs: legs.slice(0, 2), total: 12 }

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter>
          <NewMatchScreen />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
const ada = async () => userEvent.click(await screen.findByRole('button', { name: /^Ada/ }))
const ghost = () => screen.findByRole('button', { name: /^Ghost/ })

beforeEach(async () => {
  await i18n.changeLanguage('de')
  await vault.wipe()
  await vault.unlock(1, btoa(String.fromCharCode(...new Uint8Array(32).fill(7))), 60)
  mocks.startMatch.mockClear()
  mocks.api.lastMatch.mockResolvedValue(undefined)
  mocks.api.ghosts.mockResolvedValue([own])
  mocks.api.ghostLegs.mockResolvedValue({ legs: legs.map((l) => ({ ...l, against: ['Cleo'] })), total: 12 })
})
afterEach(cleanup)

it('has no ghost to offer before the first leg, nor for rules without one', async () => {
  mocks.api.ghosts.mockResolvedValue([])
  show()
  await waitFor(async () => expect(await ghost()).toHaveTextContent('erst nach deinem ersten Leg'))
  expect(await ghost()).toBeDisabled()
  cleanup()
  mocks.api.ghosts.mockResolvedValue([own])
  show()
  await waitFor(async () => expect(await ghost()).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: '301' }))
  expect(await ghost()).toBeDisabled()
  expect(await ghost()).toHaveTextContent('noch kein Leg mit diesen Regeln')
})

it('throws random legs unless others are chosen, ten at most, in the order in which they were chosen', async () => {
  const user = userEvent.setup()
  show()
  await ada()
  await waitFor(async () => expect(await ghost()).toBeEnabled())
  await user.click(await ghost())
  expect(screen.getByRole('button', { name: 'Zufällig' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('Aus 12 Legs')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Selbst auswählen' }))
  const rows = await screen.findAllByRole('button', { name: /gegen Cleo/ })
  for (const i of [2, 0, 1, 3, 4, 5, 6, 7, 8, 9]) await user.click(rows[i])
  expect(rows[10]).toBeDisabled()
  await user.click(rows[1])
  expect(rows[10]).toBeEnabled()
  await user.click(screen.getByRole('button', { name: '9 Legs übernehmen' }))
  await user.click(screen.getByRole('button', { name: 'Match starten' }))
  const sent = mocks.startMatch.mock.calls[0][0] as { ghost: { kind: string; legs: GhostLeg[] } }
  expect(sent.ghost).toEqual({ kind: 'chosen', legs: [2, 0, 3, 4, 5, 6, 7, 8, 9].map((i) => legs[i]) })
})

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

it('begins empty and offers what was played last for as long as the account wants', async () => {
  const last: LastMatch = { startedAt: ago(90), playedAt: ago(29), config, remote: false, ghost: { kind: 'chosen', legs: [legs[3]] }, sides: [{ name: null, playerIds: ['p-ada'] }, { name: null, playerIds: [GHOST_ID] }] }
  mocks.api.lastMatch.mockResolvedValue({ ...last, playedAt: ago(31) })
  show()
  expect(await screen.findByRole('button', { name: 'Match starten' })).toBeDisabled()
  await waitFor(() => expect(mocks.api.lastMatch).toHaveBeenCalled())
  expect(screen.queryByRole('button', { name: 'Wie zuletzt' })).toBeNull()
  cleanup()
  await vault.remove('last-match')
  mocks.api.lastMatch.mockResolvedValue(last)
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Wie zuletzt' }))
  // Only filled in. The match is begun by whoever plays it.
  expect(mocks.startMatch).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Match starten' })).toBeEnabled()
  expect(await screen.findByText(/^1 Leg, Average/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Auswahl ändern' }))
  expect((await screen.findAllByRole('button', { name: /gegen Cleo/ })).map((row) => row.getAttribute('aria-pressed')).indexOf('true')).toBe(3)
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import i18n from '../i18n'
import { PasswordConfirmProvider } from '../ui/PasswordConfirm'
import { ToastProvider } from '../ui/Toast'
import { ResetOwnDialog } from './PlayerData'
import { TestDataTab } from './TestDataTab'

const mocks = vi.hoisted(() => ({
  retry: vi.fn(),
  api: {
    confirmPassword: vi.fn(), resetPlayer: vi.fn(),
    admin: { testData: vi.fn(), inventTestData: vi.fn(), clearTestData: vi.fn(), resetAll: vi.fn() },
  },
}))
vi.mock('../api/endpoints', () => ({ api: mocks.api }))
vi.mock('../app/session', () => ({ useSession: () => ({ retry: mocks.retry }) }))

const user = userEvent.setup()
const press = async (name: string) => user.click(await screen.findByRole('button', { name }))
const show = (content = <TestDataTab />) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <PasswordConfirmProvider>{content}</PasswordConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>,
  )

beforeEach(async () => {
  vi.resetAllMocks()
  await i18n.changeLanguage('de')
  mocks.api.admin.testData.mockResolvedValue({ matches: 0, tournaments: 0 })
})

it('opens with the password only', async () => {
  mocks.api.admin.testData.mockRejectedValueOnce(new ApiError(403, 'password_confirmation_required'))
  mocks.api.confirmPassword.mockRejectedValueOnce(new ApiError(401, 'invalid_credentials')).mockResolvedValueOnce(undefined)
  show()
  const password = await screen.findByLabelText('Passwort')
  expect(screen.queryByText('Zurücksetzen')).toBeNull()
  await user.type(password, 'falsch{Enter}')
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  await user.clear(password)
  await user.type(password, 'richtig{Enter}')
  expect(await screen.findByRole('button', { name: 'Erzeugen' })).toBeInTheDocument()
  expect(mocks.api.confirmPassword).toHaveBeenLastCalledWith('richtig')
})

it('makes up data part by part, and deletes it again', async () => {
  let matches = 0
  let tournaments = 0
  mocks.api.admin.testData.mockImplementation(() => Promise.resolve({ matches, tournaments }))
  mocks.api.admin.inventTestData.mockImplementation(({ part }: { part: string }) => {
    matches += 8
    if (part !== 'matches') tournaments++
    return Promise.resolve({ matches, tournaments })
  })
  mocks.api.admin.clearTestData.mockImplementation(() => {
    matches = tournaments = 0
    return Promise.resolve()
  })
  show()
  await press('Erzeugen')
  expect(await screen.findByText('48 Matches, 2 Turniere')).toBeInTheDocument()
  expect(mocks.api.admin.inventTestData.mock.calls.map(([body]) => (body as { part: string }).part)).toEqual(['matches', 'matches', 'matches', 'matches', 'knockout', 'league'])
  expect(mocks.api.admin.inventTestData).toHaveBeenLastCalledWith({ part: 'league', name: 'Testliga' })
  // The account says whether there are any.
  expect(mocks.retry).toHaveBeenCalled()
  await press('Löschen')
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Löschen' }))
  expect(await screen.findByRole('button', { name: 'Erzeugen' })).toBeInTheDocument()
  expect(screen.queryByText(/Turnier/)).toBeNull()
})

it('empties with or without the players, and other accounts only if told to', async () => {
  show()
  const rows = async () => screen.findAllByRole('button', { name: 'Zurücksetzen' })
  await user.click((await rows())[0])
  expect(screen.queryByRole('switch')).toBeNull()
  await press('Werte löschen')
  expect(mocks.api.admin.resetAll).toHaveBeenLastCalledWith({ guests: false })
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await user.click((await rows())[1])
  await press('Alles löschen')
  expect(mocks.api.admin.resetAll).toHaveBeenLastCalledWith({ guests: true, accounts: false })
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await user.click((await rows())[1])
  await user.click(screen.getByRole('switch', { name: 'Auch alle anderen Konten löschen' }))
  await press('Alles löschen')
  expect(mocks.api.admin.resetAll).toHaveBeenLastCalledWith({ guests: true, accounts: true })
})

it('asks for the password each time the own statistics are to go', async () => {
  const onClose = vi.fn()
  mocks.api.resetPlayer.mockRejectedValueOnce(new ApiError(401, 'invalid_credentials')).mockResolvedValueOnce(undefined)
  show(<ResetOwnDialog open playerId="p" onClose={onClose} />)
  expect(screen.getByRole('button', { name: 'Zurücksetzen' })).toBeDisabled()
  await user.type(screen.getByLabelText('Passwort'), 'falsch')
  await press('Zurücksetzen')
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(onClose).not.toHaveBeenCalled()
  await user.clear(screen.getByLabelText('Passwort'))
  await user.type(screen.getByLabelText('Passwort'), 'richtig{Enter}')
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  expect(mocks.api.resetPlayer).toHaveBeenLastCalledWith('p', 'richtig')
})

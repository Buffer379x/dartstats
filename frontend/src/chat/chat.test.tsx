import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { ChatMessage } from '../api/types'
import i18n from '../i18n'
import * as vault from '../offline/vault'
import { ToastProvider } from '../ui/Toast'
import { ChatButton, ChatDialog } from './Chat'
import { lastRead, rememberRead } from './read'
import { useChat } from './useChat'

const me = { id: 1, playerId: 'ada', name: 'Ada' }
vi.mock('../app/session', () => ({ useMe: () => me }))
const server = vi.hoisted(() => ({ all: [] as ChatMessage[], online: true }))
const api = vi.hoisted(() => ({ messages: vi.fn(), sendMessage: vi.fn() }))
vi.mock('../api/endpoints', () => ({ api }))

const write = (playerId: string, text: string, id: string = crypto.randomUUID()) => {
  const known = server.all.find((m) => m.id === id)
  if (!known) server.all.push({ id, seq: server.all.length * 3 + 1, playerId, name: playerId === 'ada' ? 'Ada' : 'Ben', text, sentAt: new Date().toISOString() })
}
const Screen = () => {
  const chat = useChat('m1', me, true, 1)
  return <><ChatButton chat={chat} /><ChatDialog chat={chat} mayWrite /></>
}
const show = () => render(<QueryClientProvider client={new QueryClient()}><ToastProvider><Screen /></ToastProvider></QueryClientProvider>)
const texts = () => [...document.querySelectorAll('.chat-text')].map((e) => e.textContent)

beforeEach(async () => {
  await i18n.changeLanguage('de')
  localStorage.clear()
  server.all = []
  server.online = true
  api.messages.mockImplementation((_: string, after: number) => {
    if (!server.online) return Promise.reject(new ApiError(0, 'offline'))
    return Promise.resolve(server.all.filter((m) => m.seq > after).slice(0, 200))
  })
  api.sendMessage.mockImplementation((_: string, { id, text }: { id: string; text: string }) => {
    if (!server.online) return Promise.reject(new ApiError(0, 'offline'))
    write('ada', text, id)
    return Promise.resolve(server.all.at(-1))
  })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('counts what has not been read, also after starting anew', async () => {
  write('ada', 'Hallo')
  write('ben', 'Moin')
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Chat, 1 neue Nachricht' }))
  expect(texts()).toEqual(['Hallo', 'Moin'])
  // Comes while it is open, so it is read.
  write('ben', 'Bereit?')
  await screen.findByText('Bereit?', undefined, { timeout: 3000 })
  await userEvent.keyboard('{Escape}')
  expect(await screen.findByRole('button', { name: 'Chat' })).toBeInTheDocument()
  // Only what is new is asked for.
  await vi.waitFor(() => expect(api.messages).toHaveBeenLastCalledWith('m1', 7, expect.anything()), 3000)
  cleanup()
  write('ben', 'Los')
  show()
  expect(await screen.findByRole('button', { name: 'Chat, 1 neue Nachricht' })).toBeInTheDocument()
})

it('loads a long conversation in parts', async () => {
  for (let i = 0; i < 450; i++) write('ben', String(i))
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Chat, 450 neue Nachrichten' }))
  expect(texts()).toEqual(Array.from({ length: 450 }, (_, i) => String(i)))
})

it('shows an own message at once and misses none written in between', async () => {
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Chat' }))
  server.online = false
  const input = screen.getByLabelText('Nachricht')
  await userEvent.type(input, '  Gut Dart  {Enter}')
  expect(texts()).toEqual(['Gut Dart'])
  expect(input).toHaveValue('')
  server.online = true
  write('ben', 'Dir auch')
  // The same one again, not another.
  await userEvent.click(await screen.findByRole('button', { name: 'Erneut senden' }))
  await vi.waitFor(() => expect(texts()).toEqual(['Dir auch', 'Gut Dart']), 3000)
  expect(server.all).toHaveLength(2)
  expect(api.sendMessage.mock.calls[0][1]).toEqual(api.sendMessage.mock.calls[1][1])
  await userEvent.type(input, '   {Enter}')
  expect(api.sendMessage).toHaveBeenCalledTimes(2)
})

it('never sends what somebody else wrote before signing in', async () => {
  let answer = () => {}
  api.sendMessage.mockImplementationOnce(() => new Promise((_, reject) => (answer = () => reject(new ApiError(0, 'offline')))))
  const era = vi.spyOn(vault, 'era').mockReturnValue('1/0')
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Chat' }))
  await userEvent.type(screen.getByLabelText('Nachricht'), 'Eins{Enter}Zwei{Enter}')
  cleanup()
  era.mockReturnValue('2/1')
  answer()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(api.sendMessage).toHaveBeenCalledTimes(1)
  era.mockRestore()
})

it('remembers the latest matches only, and never goes back', () => {
  for (let i = 0; i < 60; i++) rememberRead(1, `m${i}`, 5)
  rememberRead(1, 'm59', 3)
  expect([lastRead(1, 'm0'), lastRead(1, 'm59'), lastRead(2, 'm59')]).toEqual([0, 5, 0])
  localStorage.setItem('dartstats.chat-read', '{"x":1}')
  expect(lastRead(1, 'm59')).toBe(0)
})

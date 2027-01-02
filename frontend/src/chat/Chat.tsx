import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ChatMessage } from '../api/types'
import { useMe } from '../app/session'
import { fmtMoment } from '../ui/format'
import { IconChat, IconSend } from '../ui/icons'
import { Modal } from '../ui/Modal'
import { Button, Section, TextInput } from '../ui/primitives'
import { useMessages, type Chat, type Outgoing } from './useChat'
import './Chat.css'

const LONGEST = 500
/** Written within this time by the same person, messages belong together. */
const TOGETHER = 5 * 60_000

/** The speech bubble in the bar of a match, with the number of messages that have not been read. */
export function ChatButton({ chat }: { chat: Chat }) {
  const { t } = useTranslation()
  const { unread } = chat
  return (
    <>
      <Button
        variant="ghost"
        iconOnly
        className="chat-button"
        aria-label={unread > 0 ? t('chat.unread', { count: unread }) : t('chat.title')}
        onClick={() => chat.setOpen(true)}
      >
        <IconChat size={22} />
        {unread > 0 ? <span className="chat-badge">{unread > 9 ? '9+' : unread}</span> : null}
      </Button>
      <span className="sr-only" role="status">
        {chat.news === null ? '' : t('chat.news', { name: chat.news })}
      </span>
    </>
  )
}

export function MessageList({ messages, outgoing = [], onAgain }: { messages: ChatMessage[]; outgoing?: Outgoing[]; onAgain?: (message: Outgoing) => void }) {
  const { t } = useTranslation()
  const me = useMe()
  return (
    <ul className="chat-list">
      {messages.map((m, i) => {
        const before = messages[i - 1]
        const own = m.playerId === me.playerId
        const follows = before?.playerId === m.playerId && Date.parse(m.sentAt) - Date.parse(before.sentAt) < TOGETHER
        return (
          <li key={m.id} className={`chat-message ${own ? 'chat-own' : ''}`}>
            {follows ? null : (
              <span className="chat-head small muted">
                <span className={own ? 'sr-only' : 'strong'}>{m.name}</span> <time dateTime={m.sentAt}>{fmtMoment(m.sentAt)}</time>
              </span>
            )}
            <span className="chat-text">{m.text}</span>
          </li>
        )
      })}
      {outgoing.map((m) => (
        <li key={m.id} className="chat-message chat-own">
          <span className="chat-text">{m.text}</span>
          {m.failed ? (
            <span className="chat-failed small">
              {t('chat.failed')}
              <Button variant="ghost" size="sm" onClick={() => onAgain?.(m)}>
                {t('chat.again')}
              </Button>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

const toEnd = (body: HTMLElement) => {
  body.scrollTop = body.scrollHeight
}

/** A browser lays the keyboard over the page. The dialog stays above it. */
function useAboveKeyboard(inside: { current: HTMLElement | null }) {
  useEffect(() => {
    const view = window.visualViewport
    const backdrop = inside.current?.closest<HTMLElement>('.modal-backdrop')
    if (!view || !backdrop) return
    const follow = () => {
      backdrop.style.setProperty('--keyboard', `${Math.max(0, Math.round(window.innerHeight - view.offsetTop - view.height))}px`)
      backdrop.style.setProperty('--seen', `${Math.round(view.height)}px`)
    }
    follow()
    view.addEventListener('resize', follow)
    view.addEventListener('scroll', follow)
    return () => {
      view.removeEventListener('resize', follow)
      view.removeEventListener('scroll', follow)
    }
  }, [inside])
}

function Conversation({ chat }: { chat: Chat }) {
  const { t } = useTranslation()
  const list = useRef<HTMLDivElement>(null)
  useAboveKeyboard(list)
  const count = chat.messages.length + chat.outgoing.length
  const shown = useRef(0)

  // To the latest one, unless somebody has gone back to read.
  useLayoutEffect(() => {
    const body = list.current?.parentElement
    if (!body || count === shown.current) return
    const last = list.current?.querySelector('li:last-child')
    const first = shown.current === 0
    shown.current = count
    const near = body.scrollHeight - body.scrollTop - body.clientHeight < (last?.clientHeight ?? 0) + 120
    if (first || near || last?.classList.contains('chat-own')) toEnd(body)
  }, [count])
  // The dialog sets the focus first, to the top of the messages. On a phone the keyboard stays away until it is asked for.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const body = list.current?.parentElement
      if (body) toEnd(body)
      if (matchMedia('(pointer: fine)').matches) body?.parentElement?.querySelector<HTMLElement>('.chat-form input')?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div ref={list} className="chat" role="log" aria-label={t('chat.title')} tabIndex={0}>
      {count === 0 ? <p className="muted">{t('chat.empty')}</p> : <MessageList messages={chat.messages} outgoing={chat.outgoing} onAgain={(m) => chat.send(m.text, m.id)} />}
    </div>
  )
}

export function ChatDialog({ chat, mayWrite }: { chat: Chat; mayWrite: boolean }) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const clean = text.trim()
    if (!clean) return
    chat.send(clean)
    setText('')
    // The keyboard stays for the next one.
    input.current?.focus()
  }
  return (
    <Modal
      open={chat.open}
      title={t('chat.title')}
      onClose={() => chat.setOpen(false)}
      footer={
        mayWrite ? (
          <form className="chat-form" onSubmit={submit}>
            <TextInput
              ref={input}
              aria-label={t('chat.message')}
              placeholder={t('chat.message')}
              autoComplete="off"
              enterKeyHint="send"
              maxLength={LONGEST}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" variant="primary" iconOnly aria-label={t('chat.send')} disabled={!text.trim()}>
              <IconSend size={22} />
            </Button>
          </form>
        ) : undefined
      }
    >
      <Conversation chat={chat} />
    </Modal>
  )
}

/** What was written during a match, below its statistics. Nothing where nobody has written. */
export function ChatSection({ match, remote, offline = false }: { match: string; remote: boolean; offline?: boolean }) {
  const { t } = useTranslation()
  const { data } = useMessages(match, { on: remote && !offline })
  if (!remote || !data?.length) return null
  return (
    <Section title={t('chat.title')}>
      <MessageList messages={data} />
    </Section>
  )
}

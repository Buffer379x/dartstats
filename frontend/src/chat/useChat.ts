import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { ChatMessage, Me } from '../api/types'
import * as vault from '../offline/vault'
import { errorText } from '../ui/format'
import { useToast } from '../ui/Toast'
import { lastRead, rememberRead } from './read'

/** As many come in one answer. */
const PAGE = 200
/** The host cannot call a device, so it asks. Often enough that a message seems to come at once. */
const POLL_FAST = 1_000
const POLL_SLOW = 5_000
/** Without anything new for this long the match is only lying there. */
const QUIET_AFTER = 10 * 60_000

const keyOf = (match: string) => ['chat', match]

/** Everything written in a match so far, the oldest first. Only what is new is fetched. */
export function useMessages(match: string, { on, every = false }: { on: boolean; every?: (() => number) | false }) {
  const queries = useQueryClient()
  return useQuery({
    queryKey: keyOf(match),
    queryFn: async ({ signal }) => {
      let all = queries.getQueryData<ChatMessage[]>(keyOf(match)) ?? []
      for (;;) {
        const news = await api.messages(match, all.at(-1)?.seq ?? 0, signal)
        if (news.length > 0) all = [...all, ...news]
        if (news.length < PAGE) return all
      }
    },
    enabled: on,
    staleTime: 0,
    retry: false,
    // A server that was set back to an older version has no chat. The match may also be gone.
    refetchInterval: ({ state: { error } }) => (every && !(error instanceof ApiError && !error.isTransient) ? every() : false),
  })
}

/** Written here. It is shown at once, and with all the others as soon as they arrive with it. */
export interface Outgoing {
  id: string
  text: string
  failed: boolean
}

export interface Chat {
  messages: ChatMessage[]
  outgoing: Outgoing[]
  unread: number
  /** Who wrote last, if that has not been read yet. */
  news: string | null
  open: boolean
  setOpen: (open: boolean) => void
  /** With an id once more, after it failed. */
  send: (text: string, id?: string) => void
}

/** The chat of a match that is open. `stamp` changes with the match, which shows that somebody is there. */
export function useChat(match: string, me: Pick<Me, 'id' | 'playerId'>, on: boolean, stamp: unknown): Chat {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [outgoing, setOutgoing] = useState<Outgoing[]>([])
  const [read, setRead] = useState(() => lastRead(me.id, match))
  /** When something has happened last. */
  const active = useRef(0)
  const { data, refetch } = useMessages(match, { on, every: () => (Date.now() - active.current > QUIET_AFTER ? POLL_SLOW : POLL_FAST) })
  const messages = data ?? []
  const last = messages.at(-1)?.seq ?? 0

  useEffect(() => {
    active.current = Date.now()
  }, [stamp, last, open])

  useEffect(() => {
    if (open) rememberRead(me.id, match, last)
  }, [open, me.id, match, last])

  // One after the other, in the order they were written.
  const queue = useRef(Promise.resolve())
  const send = (text: string, id: string = crypto.randomUUID()) => {
    setOutgoing((all) => [...all.filter((m) => m.id !== id), { id, text, failed: false }])
    const writer = vault.era()
    queue.current = queue.current.then(async () => {
      // Somebody else may have signed in on this device while it waited. It would be sent in their name.
      if (vault.era() !== writer) return
      try {
        await api.sendMessage(match, { id, text })
        // Not taken from the answer: somebody else may have written in between.
        await refetch()
      } catch (error) {
        if (vault.era() !== writer) return
        setOutgoing((all) => all.map((m) => (m.id === id ? { ...m, failed: true } : m)))
        if (!(error instanceof ApiError) || !error.isTransient) toast.show(errorText(error), 'danger')
      }
    })
  }

  const arrived = new Set(messages.map((m) => m.id))
  const fresh = open ? [] : messages.filter((m) => m.seq > read && m.playerId !== me.playerId)
  return {
    messages,
    outgoing: outgoing.filter((m) => !arrived.has(m.id)),
    unread: fresh.length,
    news: fresh.at(-1)?.name ?? null,
    open,
    setOpen: (next) => {
      setRead(last)
      setOpen(next)
    },
    send,
  }
}

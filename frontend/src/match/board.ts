import { useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { BoardView } from '../api/types'

export interface BoardState {
  /** ended: the code is not or no longer valid. */
  phase: 'loading' | 'ready' | 'ended'
  view: BoardView | null
  offline: boolean
}

const FAST = 2_000
const SLOW = 5_000
const SLOW_AFTER = 60_000
const AFTER_ERROR = 8_000

/** What is new on top of what is there. Another match starts over. */
export function mergeBoard(known: BoardView | null, news: BoardView): BoardView | null {
  if (!news.match || known?.match?.id !== news.match.id) return news
  const events = [...known.events, ...news.events.filter((e) => e.seq > known.events.length)]
  // A gap: better everything once more than a wrong score.
  return events.length === news.match.version ? { match: news.match, events } : null
}

/** Follows a scoreboard without an account. Use it with key={code}. */
export function useBoard(code: string): BoardState {
  const [state, setState] = useState<BoardState>({ phase: 'loading', view: null, offline: false })

  useEffect(() => {
    let stopped = false
    let running = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let view: BoardView | null = null
    let lastChange = Date.now()

    const ask = async () => {
      clearTimeout(timer)
      if (running || stopped || document.visibilityState !== 'visible') return
      running = true
      let wait = FAST
      try {
        const match = view?.match
        const news = await api.viewBoard(code, match ? { match: match.id, revision: match.revision, version: match.version } : undefined)
        if (stopped) return
        if (news) {
          const merged = mergeBoard(view, news)
          // Waiting for a match is answered anew each time.
          if (merged?.match || view?.match) lastChange = Date.now()
          view = merged
          wait = merged ? FAST : 0
          if (merged) setState({ phase: 'ready', view: merged, offline: false })
        } else {
          setState((s) => (s.offline ? { ...s, offline: false } : s))
        }
        if (Date.now() - lastChange > SLOW_AFTER) wait = SLOW
      } catch (error) {
        if (stopped) return
        if (error instanceof ApiError && error.status === 404) {
          stopped = true
          setState({ phase: 'ended', view: null, offline: false })
          return
        }
        wait = AFTER_ERROR
        setState((s) => ({ ...s, offline: true }))
      } finally {
        running = false
      }
      timer = setTimeout(() => void ask(), wait)
    }

    void ask()
    const wake = () => void ask()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
    }
  }, [code])

  return state
}

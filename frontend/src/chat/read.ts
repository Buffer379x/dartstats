/** How far somebody has read, by account and match. Kept on this device only: it is no news to anybody else. */
const KEY = 'dartstats.chat-read'
const MOST = 50

type Entry = [key: string, seq: number]

const nameOf = (account: number, match: string) => `${account}:${match}`

function load(): Entry[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(entries) ? entries.filter((e): e is Entry => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number') : []
  } catch {
    return []
  }
}

export const lastRead = (account: number, match: string): number => load().find(([key]) => key === nameOf(account, match))?.[1] ?? 0

/** The latest match stands last. Older ones than these are forgotten. */
export function rememberRead(account: number, match: string, seq: number): void {
  const key = nameOf(account, match)
  const entries = load()
  const before = entries.find(([other]) => other === key)?.[1] ?? 0
  if (seq <= before) return
  try {
    localStorage.setItem(KEY, JSON.stringify([...entries.filter(([other]) => other !== key), [key, seq]].slice(-MOST)))
  } catch {
    // Without storage it is only forgotten when the match is left.
  }
}

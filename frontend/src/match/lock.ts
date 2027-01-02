/**
 * One writer per match. Web Locks cover all tabs of the browser; where they are
 * missing, at least the sessions within this tab take turns.
 */
const queues = new Map<string, Promise<unknown>>()

const nameOf = (id: string) => `dartstats-match-${id}`

function queue<T>(name: string, run: () => Promise<T>): Promise<T> {
  const turn = (queues.get(name) ?? Promise.resolve()).then(run)
  const settled = turn.catch(() => undefined).then(() => {
    if (queues.get(name) === settled) queues.delete(name)
  })
  queues.set(name, settled)
  return turn
}

/** Runs what must not happen at the same time, one after the other. */
export function inOrder(name: string, run: () => Promise<void>): Promise<void> {
  const full = `dartstats-${name}`
  return 'locks' in navigator ? navigator.locks.request(full, run) : queue(full, run)
}

/** Waits until nobody else holds the match. */
export const lockMatch = (id: string, run: () => Promise<void>): Promise<void> => inOrder(`match-${id}`, run)

/** Returns null at once if somebody else holds the match. */
export function tryLockMatch<T>(id: string, run: () => Promise<T>): Promise<T | null> {
  const name = nameOf(id)
  if ('locks' in navigator) {
    return navigator.locks.request(name, { ifAvailable: true }, (lock) => (lock ? run() : null)) as Promise<T | null>
  }
  return queues.has(name) ? Promise.resolve(null) : queue(name, run)
}

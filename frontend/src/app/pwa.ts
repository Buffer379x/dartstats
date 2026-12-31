import { registerSW } from 'virtual:pwa-register'
import { useSyncExternalStore } from 'react'

/**
 * A new version is downloaded in the background and waits. Nothing reloads until
 * someone calls applyUpdate(); the UI must not offer that during a running visit.
 */
let waiting = false
const listeners = new Set<() => void>()
let registered: ServiceWorkerRegistration | undefined
let activate: (reload?: boolean) => Promise<void> = async () => undefined

export function registerServiceWorker(): void {
  activate = registerSW({
    onNeedRefresh() {
      waiting = true
      listeners.forEach((l) => l())
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return
      registered = registration
      const check = () => {
        if (navigator.onLine && document.visibilityState === 'visible') void registration.update().catch(() => undefined)
      }
      setInterval(check, 60 * 60_000)
      document.addEventListener('visibilitychange', check)
    },
  })
}

export function useUpdateAvailable(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => waiting,
  )
}

/** The server has a new version: load it now instead of at the next regular check. */
export const lookForUpdate = () => void registered?.update().catch(() => undefined)

/** Call after session.settled() so the last entry is on disk. */
export const applyUpdate = () => activate(true)

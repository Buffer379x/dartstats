/** Identifies this browser for the scoring lease. Random, carries no personal data. */
let fallback: string | null = null

export function deviceId(): string {
  try {
    const known = localStorage.getItem('dartstats.device')
    if (known) return known
    const id = crypto.randomUUID()
    localStorage.setItem('dartstats.device', id)
    return id
  } catch {
    return (fallback ??= crypto.randomUUID())
  }
}

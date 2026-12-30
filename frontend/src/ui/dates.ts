/** A local calendar day (YYYY-MM-DD) as exact instants. A bare date would be read as a UTC day by the server. */
export const dayStart = (day: string): string => new Date(`${day}T00:00:00`).toISOString()
export const dayEnd = (day: string): string => new Date(`${day}T23:59:59.999`).toISOString()

export function dayOf(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

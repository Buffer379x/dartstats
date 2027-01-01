import type { Arrivals } from '../codes/useLobby'

export interface TeamDraft {
  name: string
  playerIds: string[]
}

/** Whoever comes with a code stands at the end, unless the line-up names them already. */
export const soloWith = (line: readonly string[], { joined, left }: Arrivals): string[] => {
  const rest = line.filter((id) => !left.includes(id))
  return [...rest, ...joined.filter((id) => !rest.includes(id))]
}

/** The same for teams: one after the other into the smallest. */
export const teamsWith = (teams: readonly TeamDraft[], { joined, left }: Arrivals): TeamDraft[] => {
  const next = teams.map((team) => ({ ...team, playerIds: team.playerIds.filter((id) => !left.includes(id)) }))
  for (const id of joined) {
    if (next.some((team) => team.playerIds.includes(id))) continue
    next.reduce((a, b) => (b.playerIds.length < a.playerIds.length ? b : a)).playerIds.push(id)
  }
  return next
}

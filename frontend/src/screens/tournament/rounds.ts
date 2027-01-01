import type { Fixture, FixtureSource, Tournament } from '../../api/types'
import i18n from '../../i18n'
import { sideDisplayName } from '../../ui/matchHelpers'

const STAGES: Record<number, string> = { 1: 'tournament.final', 2: 'tournament.semifinal', 3: 'tournament.quarterfinal', 4: 'tournament.round16' }

export const THIRD = 'third'

/** In a knockout the last rounds have names of their own. */
export function roundName(tournament: Pick<Tournament, 'kind' | 'rounds'>, round: number): string {
  const stage = tournament.kind === 'knockout' ? STAGES[tournament.rounds.length - round] : undefined
  return stage ? i18n.t(stage) : i18n.t('tournament.round', { round: round + 1 })
}

/** With a number where the round has several. */
function fixtureName(tournament: Tournament, id: string): string {
  const round = tournament.rounds.findIndex((fixtures) => fixtures.some((f) => f.id === id))
  const fixtures = tournament.rounds[round].filter((f) => f.id !== THIRD)
  const name = roundName(tournament, round)
  return fixtures.length > 1 ? `${name} ${fixtures.findIndex((f) => f.id === id) + 1}` : name
}

export const entrantName = (tournament: Pick<Tournament, 'entrants'>, index: number): string => sideDisplayName(tournament.entrants[index])

/** Who plays there, or where they will come from. */
export function sideName(tournament: Tournament, fixture: Fixture, side: 0 | 1): string {
  const entrant = fixture.entrants[side]
  if (entrant !== null) return entrantName(tournament, entrant)
  const source = fixture.from[side] as FixtureSource
  return 'winnerOf' in source
    ? i18n.t('tournament.winnerOf', { fixture: fixtureName(tournament, source.winnerOf) })
    : i18n.t('tournament.loserOf', { fixture: fixtureName(tournament, source.loserOf) })
}

export const isReady = (f: Fixture): boolean => f.match === null && f.winner === null && f.entrants.every((e) => e !== null)

/** Whether a match is between these two. After a correction a fixture may have got others. */
export function isMatchOf(tournament: Pick<Tournament, 'entrants'>, f: Fixture, sides: { members: { playerId: string }[] }[]): boolean {
  const key = (members: { playerId: string }[]) => members.map((m) => m.playerId).sort().join()
  const expected = f.entrants.map((e) => (e === null ? '' : key(tournament.entrants[e].members)))
  return sides.map((side) => key(side.members)).sort().join('|') === expected.sort().join('|')
}

export const openFixtures = (tournament: Pick<Tournament, 'rounds'>): number =>
  tournament.rounds.flat().filter((f) => f.winner === null).length

export const matchesOf = (tournament: Pick<Tournament, 'rounds'>): number => tournament.rounds.flat().length

/** How many matches the setup leads to. */
export const matchCount = (kind: Tournament['kind'], entrants: number, options: { twice: boolean; third: boolean }): number =>
  kind === 'knockout'
    ? entrants - 1 + (options.third && entrants >= 4 ? 1 : 0)
    : (entrants * (entrants - 1) / 2) * (options.twice ? 2 : 1)

/** Rows and columns of the bracket: a fixture stands in the middle of the two it follows. */
export function slotOf(id: string): { row: number; span: number } {
  const [round, index] = id.slice(1).split('-').map(Number)
  const span = 2 ** (round - 1)
  return { row: (index - 1) * span + 1, span }
}

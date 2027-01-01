import type { SavedProgram } from '../api/types'
import { useMe } from '../app/session'

export const MAX_PROGRAMS = 20
export const MAX_NAME = 40

const key = (name: string) => name.trim().toLowerCase()

export const named = (programs: SavedProgram[], name: string) => programs.find((p) => key(p.name) === key(name))

/** A program with a name that is already there takes the place of the old one, a new one comes last. */
export function withProgram(programs: SavedProgram[], program: SavedProgram): SavedProgram[] {
  const next = { ...program, name: program.name.trim() }
  return named(programs, next.name) ? programs.map((p) => (key(p.name) === key(next.name) ? next : p)) : [...programs, next]
}

export function usePrograms(): SavedProgram[] {
  const me = useMe()
  // Kept on this device since before there were programs, an account may come without them.
  return (me.settings as Partial<typeof me.settings>).programs ?? []
}

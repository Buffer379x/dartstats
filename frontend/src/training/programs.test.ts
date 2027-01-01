import { describe, expect, it } from 'vitest'
import type { SavedProgram } from '../api/types'
import type { GameConfig, Target } from '../engine'
import { setupOf } from '../screens/setup/useGameSetup'
import { isSameSetup, targetsLabel } from '../ui/modes'
import { named, withProgram } from './programs'

const exercise = (targets: Target[], visits = 20): GameConfig => ({ mode: 'targets', targets, visits, format: { type: 'first_to', legs: 1, sets: 1 } })
const saved = (name: string, visits = 20): SavedProgram => ({ name, config: exercise(['D16'], visits) })

describe('own training programs', () => {
  it('keeps every name once, whatever its case', () => {
    const programs = [saved('Warm up'), saved('Doubles')]
    expect(withProgram(programs, saved(' warm UP ', 10))).toEqual([saved('warm UP', 10), saved('Doubles')])
    expect(withProgram(programs, saved('Bull')).map((p) => p.name)).toEqual(['Warm up', 'Doubles', 'Bull'])
    expect(named(programs, 'doubles ')).toBe(programs[1])
  })

  it('puts a list of targets back into the form as it was', () => {
    const all: Target[] = Array.from({ length: 20 }, (_, i): Target => `D${i + 1}`)
    expect(setupOf(exercise(['T20']))).toMatchObject({ ring: 'T', aim: 20 })
    expect(setupOf(exercise(['SB']))).toMatchObject({ ring: 'S', aim: 25 })
    expect(setupOf(exercise(['DB']))).toMatchObject({ ring: 'D', aim: 25 })
    expect(setupOf(exercise(all))).toMatchObject({ ring: 'D', aim: 'all' })
    expect(setupOf(exercise(['D16', 'SB']))).toMatchObject({ aim: 'own', targets: ['D16', 'SB'] })
    expect(setupOf(exercise(all.toReversed()))).toMatchObject({ aim: 'own', targets: all.toReversed() })
  })

  it('names a few targets and counts many', () => {
    expect(targetsLabel(['D16', 'D8', 'T20'])).toMatch(/^\S+ D16, D8, T20$/)
    expect(targetsLabel(['D1', 'D2', 'D3', 'D4', 'D5'])).toMatch(/^5 \S+$/)
  })

  it('tells programs apart by their legs', () => {
    const x01 = (legs: number): GameConfig => ({ mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs, sets: 1 } })
    expect(isSameSetup(x01(3), x01(3))).toBe(true)
    expect(isSameSetup(x01(3), x01(1))).toBe(false)
  })
})

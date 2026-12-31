import { useMemo, useState } from 'react'
import type { CricketVariant, GameConfig, SegmentRule } from '../../engine'

export type ModeChoice = '301' | '501' | '701' | '901' | 'custom' | 'cricket'
export const MODES: ModeChoice[] = ['301', '501', '701', '901', 'custom', 'cricket']

export interface GameSetup {
  mode: ModeChoice
  customStart: string
  inRule: SegmentRule
  outRule: SegmentRule
  variant: CricketVariant
  formatType: 'first_to' | 'best_of'
  legs: number
  sets: number
}

function initial(config: GameConfig | undefined, defaults: Partial<GameSetup>): GameSetup {
  const x01 = config?.mode === 'x01' ? config : undefined
  const known = MODES.find((m) => m === String(x01?.start))
  return {
    mode: config?.mode === 'cricket' ? 'cricket' : x01 ? (known ?? 'custom') : '501',
    customStart: String(x01?.start ?? 501),
    inRule: x01?.in ?? 'straight',
    outRule: x01?.out ?? 'double',
    variant: config?.mode === 'cricket' ? config.variant : 'standard',
    formatType: config?.format.type ?? 'first_to',
    legs: config?.format.legs ?? 3,
    sets: config?.format.sets ?? 1,
    ...defaults,
  }
}

/** What is played, as entered. `bestOf` tells whether the number of sides allows that format. */
export function useGameSetup(config: GameConfig | undefined, bestOf: boolean, defaults: Partial<GameSetup> = {}) {
  const [game, setGame] = useState(() => initial(config, defaults))
  const type = bestOf ? game.formatType : 'first_to'

  // "Best of" an even number could end in a draw.
  const countable = (n: number) => (type === 'best_of' && n % 2 === 0 ? n - 1 : n)
  const legs = countable(game.legs)
  const sets = countable(game.sets)

  const result = useMemo<GameConfig>(() => {
    const format = { type, legs, sets }
    if (game.mode === 'cricket') return { mode: 'cricket', variant: game.variant, format }
    const start = Number.parseInt(game.mode === 'custom' ? game.customStart : game.mode, 10)
    return { mode: 'x01', start: Number.isFinite(start) ? start : 0, in: game.inRule, out: game.outRule, format }
  }, [game.mode, game.customStart, game.variant, game.inRule, game.outRule, type, legs, sets])

  return {
    game: { ...game, formatType: type, legs, sets },
    config: result,
    change: (part: Partial<GameSetup>) => setGame((prev) => ({ ...prev, ...part })),
  }
}

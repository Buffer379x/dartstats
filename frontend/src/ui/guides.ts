import type { DartCode, GameConfig } from '../engine'

/** One for each game and, since they differ that much, for each program of the checkout training. */
export const GUIDES = [
  'x01', 'cricket', 'shanghai', 'clock', 'highscore', 'halveit', 'baseball', 'killer',
  'bobs27', 'jdc', 'targets', 'catch40', 'ladder', 'fixed', 'random',
] as const
export type GuideId = (typeof GUIDES)[number]

export const guideOf = (config: GameConfig): GuideId => (config.mode === 'checkout' ? config.program : config.mode)

interface GuideFigures {
  /** Where the darts of the examples go. Without, every field counts. */
  lit?: DartCode[]
  /** The darts of each example. Their results are in the texts, and guides.test.ts has the engine count them. */
  examples: DartCode[][]
}

const each = (rings: string, ...numbers: number[]) => numbers.flatMap((n) => [...rings].map((ring) => `${ring}${n}` as DartCode))
const doubles = [...each('D', ...Array.from({ length: 20 }, (_, i) => i + 1)), 'DB' as DartCode]

/** What the texts cannot show: where to throw, and a visit as it is entered. */
export const GUIDE_FIGURES: Record<GuideId, GuideFigures> = {
  x01: { lit: ['T20', 'D20'], examples: [['T20', 'D20'], ['S20', 'S12']] },
  cricket: { lit: [...each('SDT', 15, 16, 17, 18, 19, 20), 'SB', 'DB'], examples: [['T20', 'S20', 'S5']] },
  shanghai: { lit: each('SDT', 5), examples: [['S5', 'T5', 'S12'], ['S5', 'D5', 'T5']] },
  clock: { lit: each('SDT', 1), examples: [['S1', 'M', 'D2']] },
  highscore: { examples: [['T20', 'T20', 'S1']] },
  halveit: { lit: each('SDT', 15), examples: [['S15', 'T15', 'S2'], ['M', 'M', 'M']] },
  baseball: { lit: each('SDT', 3), examples: [['S3', 'T3', 'S17']] },
  killer: { lit: ['D8', 'D14'], examples: [['D8', 'D14', 'S3']] },
  bobs27: { lit: doubles, examples: [['D1', 'M', 'D1'], ['M', 'M', 'M']] },
  jdc: { lit: each('SDT', 10), examples: [['S10', 'D10', 'T10'], ['D1', 'M', 'D3']] },
  targets: { lit: ['T20'], examples: [['T20', 'S20', 'S1']] },
  catch40: { lit: ['T15', 'D8'], examples: [['T15', 'D8']] },
  ladder: { lit: ['S9', 'D16'], examples: [['S9', 'D16']] },
  fixed: { lit: ['T20', 'T11', 'D14'], examples: [['T20', 'T11', 'D14']] },
  random: { lit: ['T17', 'D18'], examples: [['T17', 'D18']] },
}

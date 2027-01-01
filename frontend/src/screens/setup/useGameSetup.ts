import { useMemo, useState } from 'react'
import {
  canPlayPlaces,
  MIN_SIDES_FOR_PLACES,
  type CheckoutTrainingConfig,
  type ClockConfig,
  type CricketVariant,
  type GameConfig,
  type ModeName,
  type SegmentRule,
  type Target,
} from '../../engine'

type X01Choice = '301' | '501' | '701' | '901' | 'custom'
export type ModeChoice = X01Choice | Exclude<ModeName, 'x01'>

const X01_CHOICES: X01Choice[] = ['301', '501', '701', '901', 'custom']
const GAMES: ModeChoice[] = [...X01_CHOICES, 'cricket', 'shanghai', 'clock', 'highscore', 'halveit', 'baseball']
export const MATCH_MODES: ModeChoice[] = [...GAMES, 'killer']
export const TRAINING_GAMES = GAMES
export const TRAINING_PROGRAMS: ModeChoice[] = ['bobs27', 'jdc', 'checkout', 'targets']

/** The number an exercise is thrown at: 1 to 20, 25 for bull, all of them in turn, or a list of one's own. */
export type Aim = number | 'all' | 'own'

export const MAX_TARGETS = 21

export interface GameSetup {
  mode: ModeChoice
  customStart: string
  inRule: SegmentRule
  outRule: SegmentRule
  variant: CricketVariant
  shanghaiRounds: number
  highscoreRounds: number
  hit: ClockConfig['hit']
  lives: number
  program: CheckoutTrainingConfig['program']
  /** Fixed: the score to finish. */
  checkoutTarget: string
  /** Ladder: where it starts and never falls below. */
  ladderStart: string
  attempts: number
  attemptVisits: number
  ring: 'S' | 'D' | 'T'
  aim: Aim
  /** For 'own', in the order in which they are thrown at. */
  targets: Target[]
  exerciseVisits: number
  formatType: 'first_to' | 'best_of'
  legs: number
  sets: number
  /** The others play on after the first has finished. */
  places: boolean
}

const DEFAULTS: GameSetup = {
  mode: '501',
  customStart: '501',
  inRule: 'straight',
  outRule: 'double',
  variant: 'standard',
  shanghaiRounds: 7,
  highscoreRounds: 10,
  hit: 'any',
  lives: 3,
  program: 'catch40',
  checkoutTarget: '121',
  ladderStart: '41',
  attempts: 10,
  attemptVisits: 3,
  ring: 'T',
  aim: 20,
  targets: [],
  exerciseVisits: 20,
  formatType: 'first_to',
  legs: 3,
  sets: 1,
  places: false,
}

/** What was played or is recommended, back in the form. */
export function setupOf(config: GameConfig): Partial<GameSetup> {
  const format = { formatType: config.format.type, legs: config.format.legs, sets: config.format.sets, places: config.format.places === true }
  switch (config.mode) {
    case 'x01':
      return {
        ...format,
        mode: X01_CHOICES.find((m) => m === String(config.start)) ?? 'custom',
        customStart: String(config.start),
        inRule: config.in,
        outRule: config.out,
      }
    case 'cricket':
      return { ...format, mode: 'cricket', variant: config.variant }
    case 'shanghai':
      return { ...format, mode: 'shanghai', shanghaiRounds: config.rounds }
    case 'highscore':
      return { ...format, mode: 'highscore', highscoreRounds: config.rounds }
    case 'clock':
      return { ...format, mode: 'clock', hit: config.hit }
    case 'killer':
      return { ...format, mode: 'killer', lives: config.lives }
    case 'halveit':
    case 'baseball':
      return { ...format, mode: config.mode }
    case 'bobs27':
    case 'jdc':
      return { mode: config.mode }
    case 'targets': {
      const [target] = config.targets
      const ring = target[0] as GameSetup['ring']
      const aim = [target.endsWith('B') ? 25 : Number(target.slice(1)), 'all' as const].find((a) => targetsOf(ring, a).join() === config.targets.join())
      return { mode: 'targets', ring, aim: aim ?? 'own', targets: aim ? [] : config.targets, exerciseVisits: config.visits }
    }
    case 'checkout':
      return {
        mode: 'checkout',
        program: config.program,
        outRule: config.out,
        ...(config.program === 'catch40' ? {} : { attempts: config.attempts, attemptVisits: config.visits }),
        ...(config.program === 'fixed' ? { checkoutTarget: String(config.targets[0]) } : {}),
        ...(config.program === 'ladder' ? { ladderStart: String(config.targets[0]) } : {}),
      }
  }
}

function targetsOf(ring: GameSetup['ring'], aim: Exclude<Aim, 'own'>): Target[] {
  if (aim === 'all') return Array.from({ length: 20 }, (_, i) => `${ring}${i + 1}`)
  if (aim === 25) return [ring === 'D' ? 'DB' : 'SB']
  return [`${ring}${aim}`]
}

/** Digits only: 41.9 or 2e2 is not what somebody wants to start from. 0 is refused by the rules. */
const whole = (value: string) => (/^\s*\d+\s*$/.test(value) ? Number(value) : 0)

export const isLegGame = (mode: ModeChoice) => mode === 'cricket' || X01_CHOICES.includes(mode as X01Choice)

function toConfig(game: GameSetup, format: GameConfig['format']): GameConfig {
  const once = { type: 'first_to', legs: 1, sets: 1 } as const
  switch (game.mode) {
    case 'cricket':
      return { mode: 'cricket', variant: game.variant, format }
    case 'shanghai':
      return { mode: 'shanghai', rounds: game.shanghaiRounds, format }
    case 'highscore':
      return { mode: 'highscore', rounds: game.highscoreRounds, format }
    case 'clock':
      return { mode: 'clock', hit: game.hit, format }
    case 'killer':
      return { mode: 'killer', lives: game.lives, numbers: [], format }
    case 'halveit':
    case 'baseball':
      return { mode: game.mode, format }
    case 'bobs27':
    case 'jdc':
      return { mode: game.mode, format: once }
    case 'targets':
      return { mode: 'targets', targets: game.aim === 'own' ? game.targets : targetsOf(game.ring, game.aim), visits: game.exerciseVisits, format: once }
    case 'checkout': {
      const shared = { mode: 'checkout', program: game.program, out: game.outRule, format: once } as const
      if (game.program === 'catch40') {
        return { ...shared, targets: Array.from({ length: 40 }, (_, i) => 61 + i), attempts: 40, visits: 2, out: 'double' }
      }
      return {
        ...shared,
        targets: game.program === 'random' ? [] : [whole(game.program === 'ladder' ? game.ladderStart : game.checkoutTarget)],
        attempts: game.attempts,
        visits: game.attemptVisits,
      }
    }
    default:
      return { mode: 'x01', start: whole(game.mode === 'custom' ? game.customStart : game.mode), in: game.inRule, out: game.outRule, format }
  }
}

/** Changing one setting takes along those that no longer fit. */
function changed(prev: GameSetup, part: Partial<GameSetup>): GameSetup {
  // The other games take as long as several legs of X01, and one of them is the usual match.
  const other = part.mode !== undefined && isLegGame(part.mode) !== isLegGame(prev.mode)
  // A list of one's own begins with what was thrown at so far.
  const begun = part.aim === 'own' && prev.targets.length === 0 && typeof prev.aim === 'number' ? { targets: targetsOf(prev.ring, prev.aim) } : {}
  const next = { ...prev, ...begun, ...(other ? { legs: isLegGame(part.mode!) ? DEFAULTS.legs : 1, sets: 1 } : {}), ...part }
  if (!next.places || (next.legs === 1 && next.sets === 1)) return next
  // Places are for one leg: the setting that was touched last counts.
  const more = part.legs !== undefined || part.sets !== undefined
  return more ? { ...next, places: false } : { ...next, legs: 1, sets: 1 }
}

export const placesPossible = (mode: ModeChoice, sideCount: number) =>
  sideCount >= MIN_SIDES_FOR_PLACES && canPlayPlaces(X01_CHOICES.includes(mode as X01Choice) ? 'x01' : mode)

/** What is played, as entered. The number of sides decides which formats there are. */
export function useGameSetup(saved: GameConfig | undefined, sideCount: number, defaults: Partial<GameSetup> = {}) {
  const [game, setGame] = useState<GameSetup>(() => ({ ...DEFAULTS, ...(saved ? setupOf(saved) : {}), ...defaults }))
  const type = sideCount <= 2 ? game.formatType : 'first_to'

  // "Best of" an even number could end in a draw.
  const countable = (n: number) => (type === 'best_of' && n % 2 === 0 ? n - 1 : n)
  const legs = countable(game.legs)
  const sets = countable(game.sets)

  const places = game.places && legs === 1 && sets === 1 && placesPossible(game.mode, sideCount)
  const config = useMemo(
    () => toConfig(game, { type, legs, sets, ...(places ? { places } : {}) }),
    [game, type, legs, sets, places],
  )

  return {
    game: { ...game, formatType: type, legs, sets, places },
    config,
    change: (part: Partial<GameSetup>) =>
      setGame((prev) => changed(prev, part)),
  }
}

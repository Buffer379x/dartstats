import i18n from '../i18n'
import {
  CLOCK_TARGETS,
  regularRounds,
  type GameConfig,
  type MatchState,
  type ModeName,
  type Target,
  type VisitRecord,
} from '../engine'
import { dartShort, fmtInt, NULL_DISPLAY } from './format'

/** What differs from mode to mode in the texts of the interface. */

export const MODE_NAMES: readonly ModeName[] = [
  'x01', 'cricket', 'shanghai', 'clock', 'highscore', 'halveit', 'baseball', 'killer', 'bobs27', 'jdc', 'checkout', 'targets',
]

export const modeName = (mode: ModeName): string => i18n.t(`modes.${mode}`)

/** For the filters. */
export const modeOptions = () => MODE_NAMES.map((mode) => ({ value: mode as string, label: modeName(mode) }))

/** X01 and Cricket are told in legs and by their averages, every other mode by its result. */
export const isClassic = (config: GameConfig) => config.mode === 'x01' || config.mode === 'cricket'

export const isSolo = (config: GameConfig) => ['bobs27', 'jdc', 'targets', 'checkout'].includes(config.mode)

const isSingleLeg = (config: GameConfig) => config.format.legs === 1 && config.format.sets === 1

/** The points of a side are the result, there are no legs to count. */
export const isDecidedByPoints = (config: GameConfig) => !isClassic(config) && isSingleLeg(config)

export function targetLabel(target: Target): string {
  if (target === 'D') return i18n.t('modes.anyDouble')
  if (target === 'T') return i18n.t('modes.anyTriple')
  return target === 'SB' ? '25/Bull' : dartShort(target)
}

export function targetsLabel(targets: readonly Target[]): string {
  const ring = targets[0][0]
  const inTurn = targets.length === 20 && targets.every((target, i) => target === `${ring}${i + 1}`)
  // More names than these do not fit into a line.
  if (!inTurn && targets.length > 4) return i18n.t('modes.targetCount', { count: targets.length })
  return i18n.t('modes.targetsOn', {
    target: inTurn ? i18n.t(`modes.all${ring as 'S' | 'D' | 'T'}`) : targets.map(targetLabel).join(', '),
  })
}

export function formatModeShort(config: GameConfig): string {
  switch (config.mode) {
    case 'x01':
      return String(config.start)
    case 'cricket':
      return `Cricket ${i18n.t(`newMatch.${config.variant}`)}`
    case 'checkout':
      return config.program === 'fixed' && config.targets.length === 1
        ? i18n.t('modes.checkoutOf', { target: config.targets[0] })
        : i18n.t(`modes.${config.program}`)
    case 'targets':
      return targetsLabel(config.targets)
    default:
      return modeName(config.mode)
  }
}

/** How it is played, without the mode: "Double Out, First to 3 Legs". */
export function formatRules(config: GameConfig): string {
  const t = i18n.t.bind(i18n)
  const { type, legs, sets } = config.format
  const parts: string[] = []
  if (config.mode === 'x01' && config.in !== 'straight') parts.push(`${t(`newMatch.${config.in}`)} In`)
  if (config.mode === 'x01' || config.mode === 'checkout') parts.push(`${t(`newMatch.${config.out}`)} Out`)
  if (config.mode === 'shanghai' || config.mode === 'highscore') parts.push(t('modes.rounds', { count: config.rounds }))
  if (config.mode === 'clock' && config.hit !== 'any') parts.push(t(`modes.only_${config.hit}`))
  if (config.mode === 'killer') parts.push(t('modes.lives', { count: config.lives }))
  if (config.mode === 'targets') parts.push(t('modes.visits', { count: config.visits }))
  if (config.mode === 'checkout') {
    parts.push(t('modes.attempts', { count: config.attempts }), t('modes.visitsEach', { count: config.visits }))
  }
  if (config.format.places) parts.push(t('newMatch.places'))
  else if (!isDecidedByPoints(config)) {
    const kind = type === 'best_of' ? t('newMatch.bestOf') : t('newMatch.firstTo')
    const legsText = t('match.countLegs', { count: legs })
    parts.push(`${kind} ${sets > 1 ? `${t('match.countSets', { count: sets })}, ${legsText}` : legsText}`)
  }
  return parts.join(', ')
}

export const formatConfigSummary = (config: GameConfig): string =>
  [formatModeShort(config), formatRules(config)].filter(Boolean).join(', ')

/** How far a leg has come. null where there is no end to count towards. */
export function legProgress(config: GameConfig, state: MatchState): string | null {
  const side = state.throwerSide
  if (side === null) return null
  switch (config.mode) {
    case 'x01':
    case 'cricket':
      return null
    case 'checkout':
      return i18n.t('modes.attemptOf', { number: state.sides[side].task?.number ?? 1, total: config.attempts })
    case 'clock':
    case 'killer': {
      const thrown = state.visits.filter((v) => v.side === side && v.set === state.set && v.leg === state.leg)
      return i18n.t('match.round', { round: thrown.length + 1 })
    }
    default: {
      const round = state.visits.filter((v) => v.side === side && v.set === state.set && v.leg === state.leg).length + 1
      const total = regularRounds(config)
      return round > total ? i18n.t('modes.extraRound') : i18n.t('modes.roundOf', { round, total })
    }
  }
}

/** The header of a running match: which leg, and how far it has come. */
export function matchProgress(config: GameConfig, state: MatchState): string {
  const leg =
    config.format.sets > 1
      ? i18n.t('match.setLeg', { set: state.set, leg: state.leg })
      : isDecidedByPoints(config) || config.format.places
        ? null
        : i18n.t('match.leg', { leg: state.leg })
  return [leg, legProgress(config, state)].filter(Boolean).join(', ')
}

/** What a visit was worth, as short as it stands on a board. */
export function visitResult(config: GameConfig, visit: VisitRecord): string {
  switch (config.mode) {
    case 'x01':
    case 'highscore':
    case 'checkout':
      return visit.bust ? i18n.t('match.bust') : String(visit.score)
    case 'cricket':
      return i18n.t('history.marksTag', { count: visit.marks ?? 0 })
    case 'killer':
      return visit.marks ? `${visit.marks}×` : '–'
    default:
      if (visit.bust) return config.mode === 'halveit' ? '÷2' : `−${visit.before - visit.after}`
      return visit.score > 0 ? `+${visit.score}` : '0'
  }
}

/** Behind the result of a visit: what is left, or what the side has after it. */
export function visitBalance(config: GameConfig, visit: VisitRecord): string {
  if (config.mode === 'cricket') return visit.score > 0 ? `+${visit.score}` : ''
  return String(visit.after)
}

/** What the number of a side counts. */
export function pointsLabel(config: GameConfig): string {
  if (config.mode === 'x01' || config.mode === 'checkout') return i18n.t('match.rest')
  if (config.mode === 'killer') return i18n.t('modes.livesLabel')
  return i18n.t(config.mode === 'clock' ? 'modes.targetsLabel' : 'match.cricketPoints')
}

/** What the result of a mode counts. See bestResult in the engine. */
export function resultLabel(config: GameConfig): string {
  if (config.mode === 'clock') return i18n.t('match.statsColDarts')
  if (config.mode === 'targets') return i18n.t('modes.hits')
  if (config.mode === 'checkout' && config.program === 'ladder') return i18n.t('stats.checkoutHighest')
  if (config.mode === 'checkout' && config.program !== 'catch40') return i18n.t('match.statsColCheckouts')
  return i18n.t('match.cricketPoints')
}

export function formatResult(config: GameConfig, result: number | null): string {
  const counted = config.mode === 'checkout' && (config.program === 'fixed' || config.program === 'random')
  return counted && result !== null ? `${result}/${config.attempts}` : fmtInt(result)
}

/**
 * The result of a side in a list: sets, legs, or the points where there is one leg only. null for
 * somebody who went around the clock alone: all targets are done then, the darts are the result.
 */
export function sideResult(
  config: GameConfig,
  side: { setsWon: number; legsWon: number; points: number },
  alone: boolean,
): string | null {
  if (config.format.sets > 1) return String(side.setsWon)
  if (!isDecidedByPoints(config)) return String(side.legsWon)
  if (config.mode === 'clock' && alone && side.points === CLOCK_TARGETS) return null
  return alone ? formatResult(config, side.points) : String(side.points)
}

/** The place of a side as an ordinal number. "–" where it was not played out. */
export const formatPlace = (place: number | null | undefined): string =>
  place ? i18n.t('match.placeNumber', { count: place, ordinal: true }) : NULL_DISPLAY

type ProgramConfig = Omit<GameConfig, 'format'>

/** Same rule as PlayerStats.php: what was drawn or only says how long it takes does not make it another program. */
export function programKey(config: ProgramConfig): string {
  const rest: Record<string, unknown> = { ...config }
  delete rest.format
  delete rest.numbers
  if (rest.program === 'random') delete rest.targets
  return JSON.stringify(Object.entries(rest).sort(([a], [b]) => a.localeCompare(b)))
}

/** The same down to the number of legs, so that choosing one would change nothing. */
export const isSameSetup = (a: GameConfig, b: GameConfig): boolean =>
  programKey(a) === programKey(b) && a.format.type === b.format.type && a.format.legs === b.format.legs && a.format.sets === b.format.sets

/** Fewer darts are better around the clock, everywhere else more is. */
export const isBetter = (config: Pick<GameConfig, 'mode'>, result: number, than: number) =>
  config.mode === 'clock' ? result < than : result > than

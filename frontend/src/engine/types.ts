/**
 * Data types of the game engine. The PHP engine (backend/app/Game) uses the same
 * JSON shapes. Rules are documented in docs/GAME-RULES.md; both engines are held
 * together by the vectors in shared/conformance.
 */

/** 'M' = miss, 'SB' = outer bull (25), 'DB' = bull (50), otherwise S/D/T + 1..20. */
export type DartCode = string

export type SegmentRule = 'straight' | 'double' | 'master'

export interface MatchFormat {
  type: 'best_of' | 'first_to'
  legs: number
  sets: number
  /** After the first side has finished, the others play on for the next places. One leg only. */
  places?: true
}

export interface X01Config {
  mode: 'x01'
  start: number
  in: SegmentRule
  out: SegmentRule
  format: MatchFormat
}

export type CricketVariant = 'standard' | 'cutthroat' | 'noscore'

export interface CricketConfig {
  mode: 'cricket'
  variant: CricketVariant
  format: MatchFormat
}

/**
 * What a dart is thrown at. S20 = any segment of the 20, SB = any bull, D20, T20 and DB = exactly
 * this one, D = any double, T = any triple.
 */
export type Target = string

export interface ShanghaiConfig {
  mode: 'shanghai'
  rounds: number
  format: MatchFormat
}

export interface HighscoreConfig {
  mode: 'highscore'
  rounds: number
  format: MatchFormat
}

export interface HalveItConfig {
  mode: 'halveit'
  format: MatchFormat
}

export interface BaseballConfig {
  mode: 'baseball'
  format: MatchFormat
}

export interface ClockConfig {
  mode: 'clock'
  hit: 'any' | 'double' | 'triple'
  format: MatchFormat
}

export interface KillerConfig {
  mode: 'killer'
  lives: number
  /** The number of every side, drawn when the match is created. */
  numbers: number[]
  format: MatchFormat
}

export interface Bobs27Config {
  mode: 'bobs27'
  format: MatchFormat
}

export interface JdcConfig {
  mode: 'jdc'
  format: MatchFormat
}

export interface TargetsConfig {
  mode: 'targets'
  /** Dart codes, one visit each in turn. */
  targets: Target[]
  visits: number
  format: MatchFormat
}

export interface CheckoutTrainingConfig {
  mode: 'checkout'
  program: 'catch40' | 'ladder' | 'fixed' | 'random'
  /** Scores to finish, in turn. Ladder: only the lowest. */
  targets: number[]
  attempts: number
  /** Visits per attempt. */
  visits: number
  out: SegmentRule
  format: MatchFormat
}

export type GameConfig =
  | X01Config
  | CricketConfig
  | ShanghaiConfig
  | HighscoreConfig
  | HalveItConfig
  | BaseballConfig
  | ClockConfig
  | KillerConfig
  | Bobs27Config
  | JdcConfig
  | TargetsConfig
  | CheckoutTrainingConfig

export type ModeName = GameConfig['mode']

/** A side is one player or one team. Members are participant ids in throwing order. */
export interface Side {
  members: string[]
}

export interface TotalVisitInput {
  participant: string
  kind: 'total'
  /** Sum of the visit. null only together with bust = true. */
  total: number | null
  bust?: boolean
  /** Darts thrown. Required for a checkout that is possible with fewer than 3 darts. */
  dartsUsed?: number | null
  /** Darts thrown at a finishing segment. null/undefined = not recorded. */
  doubleAttempts?: number | null
}

export interface DartsVisitInput {
  participant: string
  kind: 'darts'
  darts: DartCode[]
}

export type VisitInput = TotalVisitInput | DartsVisitInput

export type MatchEvent =
  | { id: string; type: 'visit'; payload: VisitInput }
  | { id: string; type: 'undo'; payload: Record<string, never> }
  | { id: string; type: 'amend'; payload: { target: string; visit: VisitInput } }
  /** The remaining places are not played out. */
  | { id: string; type: 'stop'; payload: Record<string, never> }

export interface VisitRecord {
  eventId: string
  participant: string
  side: number
  set: number
  leg: number
  /** 1-based number of this side's visit within the leg. */
  round: number
  kind: 'total' | 'darts'
  darts: DartCode[] | null
  /** Points counted for this visit (0 on bust). Cut-throat: points handed out. Killer: lives taken. */
  score: number
  /** Cricket: marks that closed or scored. Modes with targets: darts that had an effect. Otherwise null. */
  marks: number | null
  dartsThrown: number
  /** Points of the side. Checkout training: what was left of the target. */
  before: number
  after: number
  /** Halve-It and Bob's 27: a visit without a hit, which costs points. */
  bust: boolean
  /** This visit ended the leg, or the leg of this side when places are played out. */
  finish: boolean
  /** Checked out score, X01 only. */
  checkout: number | null
  /** Darts at a finishing segment, null = not recorded. */
  doubleAttempts: number | null
}

export interface SideState {
  setsWon: number
  /** Legs won in the current set. */
  legsWon: number
  legsTotal: number
  /** X01: points remaining. Killer: lives. Clock: targets done. Otherwise points scored. */
  points: number
  /** X01: in-rule fulfilled. Killer: is a killer. Always true for other modes. */
  opened: boolean
  /** Cricket: marks per target (0..3). null for other modes. */
  marks: Record<string, number> | null
  /** Checkout training only. */
  task?: { number: number; target: number; rest: number; visits: number }
  /** Only when places are played out. null = still playing, or not played out. */
  place?: number | null
}

export interface LegRecord {
  set: number
  leg: number
  starter: number
  winner: number
}

export interface MatchState {
  status: 'live' | 'finished'
  set: number
  leg: number
  starter: number
  throwerSide: number | null
  thrower: string | null
  sides: SideState[]
  legs: LegRecord[]
  visits: VisitRecord[]
  /** Set once the match is finished. */
  winner: number | null
}

export type EngineErrorCode =
  | 'invalid_config'
  | 'invalid_sides'
  | 'invalid_dart'
  | 'invalid_visit'
  | 'impossible_total'
  | 'impossible_checkout'
  | 'darts_used_required'
  | 'incomplete_visit'
  | 'darts_after_end'
  | 'wrong_thrower'
  | 'match_finished'
  | 'nothing_to_undo'
  | 'unknown_target'

export class EngineError extends Error {
  readonly code: EngineErrorCode
  constructor(code: EngineErrorCode) {
    super(code)
    this.name = 'EngineError'
    this.code = code
  }
}

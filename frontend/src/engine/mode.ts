import type { GameConfig, SideState, VisitInput, VisitRecord } from './types'

export interface VisitOutcome<S> {
  /** New state of the throwing side when only that one changed. */
  own?: S
  /** New state of all sides when a visit affects opponents, otherwise null. */
  sides: S[] | null
  /** 'self', the index of another side, or null while the leg goes on. */
  winner: 'self' | number | null
  result: Pick<
    VisitRecord,
    'score' | 'marks' | 'dartsThrown' | 'before' | 'after' | 'bust' | 'checkout' | 'doubleAttempts'
  >
}

/**
 * One game mode covers exactly one leg. Turn order, legs, sets, undo and
 * corrections live in match.ts and are shared by all modes.
 */
export interface GameMode<C extends GameConfig, S> {
  /** For one side and one leg only. */
  solo?: boolean
  /** A side finishes on its own, so that the others can play on for places. */
  places?: boolean
  validate(config: C, sideCount: number): void
  initial(config: C): S
  apply(sides: readonly S[], index: number, visit: VisitInput, config: C): VisitOutcome<S>
  view(state: S): Pick<SideState, 'points' | 'opened' | 'marks' | 'task'>
  /** Eliminated sides are skipped until the leg ends. */
  out?(state: S): boolean
}

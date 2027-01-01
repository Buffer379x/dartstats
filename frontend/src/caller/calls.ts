import type { ScoreMeta } from '../api/types'
import { suggestCheckouts, type MatchState, type VisitRecord } from '../engine'
import i18n from '../i18n'
import { formatPlace, isDecidedByPoints, resultLabel } from '../ui/modes'
import { sideDisplayName } from '../ui/matchHelpers'
import { scoringOf } from '../screens/match/visitLogic'

/** One thing to say. */
export interface Call {
  /** For a voice that can say anything. */
  text: string
  /** The same in the words of the recorded voices, which know no names. Null if they have none for it. */
  plain: string | null
  /** Who it is about, and whether the name comes first. Only if names are wanted. */
  name?: string
  nameFirst?: boolean
}
/** As many legs are recorded with their number. */
const LEGS = 15
const plainly = (text: string): Call => ({ text, plain: text })

/** What the visit was worth, in words that can be heard. */
function result({ config }: ScoreMeta, visit: VisitRecord): string {
  const nothing = i18n.t('caller.nothing')
  if (config.mode === 'cricket') return visit.marks ? i18n.t('caller.marks', { count: visit.marks }) : nothing
  if (visit.bust && config.mode === 'halveit') return i18n.t('caller.halved')
  if (visit.bust && config.mode === 'bobs27') return i18n.t('caller.minus', { points: visit.before - visit.after })
  if (visit.bust) return i18n.t('match.bust')
  return visit.score > 0 ? String(visit.score) : nothing
}

/** The first double of the own number costs nobody a life. */
function killer(before: MatchState, after: MatchState, visit: VisitRecord): string[] {
  // Several visits may have come at once. Nobody hits anything that counts before their own double.
  const since = after.visits.slice(before.visits.length, -1)
  const armed = !before.sides[visit.side].opened && after.sides[visit.side].opened && Boolean(visit.marks) && !since.some((v) => v.side === visit.side && v.marks)
  const lives = (visit.marks ?? 0) - (armed ? 1 : 0)
  return [
    ...(armed ? [i18n.t('caller.killer')] : []),
    ...(lives > 0 ? [i18n.t('caller.lives', { count: lives })] : armed ? [] : [i18n.t('caller.nothing')]),
  ]
}

/** What is left for whoever throws next, as soon as they can finish with one visit. */
function required(meta: ScoreMeta, state: MatchState, names: boolean): Call | null {
  if (state.throwerSide === null) return null
  const scoring = scoringOf(meta.config, state.sides[state.throwerSide])
  if (!scoring || scoring.collected !== undefined || !scoring.opened) return null
  if (suggestCheckouts(scoring.before, 3, scoring.rules.out, { limit: 1 }).length === 0) return null
  const plain = i18n.t('caller.requiresPlain', { points: scoring.before })
  if (!names) return plainly(plain)
  const name = meta.sides[state.throwerSide].members.find((m) => m.id === state.thrower)?.name ?? ''
  return { text: i18n.t('caller.requires', { name, points: scoring.before }), plain, name, nameFirst: true }
}

/**
 * What a caller says about the step from one state to the next. Nothing about what is taken back or
 * corrected: that is no news to anybody. After several visits at once only the last one counts.
 * Without `names` nobody is named, neither players nor teams.
 */
export function callsFor(meta: ScoreMeta, before: MatchState, after: MatchState, names = true): Call[] {
  const visit = after.visits.at(-1)
  // Ended by hand while some were still playing for their places.
  const same = after.visits.length === before.visits.length && visit?.eventId === before.visits.at(-1)?.eventId
  if (same && after.status === 'finished' && before.status !== 'finished') return [plainly(i18n.t('match.matchFinished'))]
  // As many as before, but another one: taken back and entered anew since this device looked last.
  if (!visit || same || after.visits.length < before.visits.length) return []
  const side = (index: number) => sideDisplayName(meta.sides[index])

  if (after.status === 'finished') {
    if (after.winner === null || meta.sides.length === 1) {
      const points = after.sides[0].points
      return meta.sides.length === 1 && isDecidedByPoints(meta.config) && meta.config.mode !== 'clock'
        ? [plainly(result(meta, visit)), { text: `${points} ${resultLabel(meta.config)}`, plain: null }]
        : [plainly(i18n.t('match.matchFinished'))]
    }
    const plain = i18n.t(visit.finish ? 'caller.matchPlain' : 'match.matchFinished')
    const name = side(after.winner)
    return [names ? { text: i18n.t(visit.finish ? 'caller.match' : 'match.matchWon', { name }), plain, name } : plainly(plain)]
  }
  const next = required(meta, after, names)
  const rest = next ? [next] : []
  const won = after.legs.length > before.legs.length ? after.legs.at(-1)! : null
  // Otherwise somebody has thrown in the next leg already.
  if (won?.leg === visit.leg && won.set === visit.set) {
    const { winner, leg } = won
    const numbered = i18n.t('caller.legPlain', { leg })
    const plain = leg > LEGS ? i18n.t('caller.gameShot') : numbered
    const name = side(winner)
    return [names ? { text: i18n.t('caller.leg', { name, leg }), plain, name } : { text: numbered, plain }, ...rest]
  }
  if (visit.finish) {
    const place = formatPlace(after.sides[visit.side].place)
    const plain = i18n.t('caller.placedPlain', { place })
    const name = side(visit.side)
    return [names ? { text: i18n.t('match.placed', { name, place }), plain, name, nameFirst: true } : plainly(plain), ...rest]
  }
  if (meta.config.mode === 'killer') return killer(before, after, visit).map(plainly)
  return [plainly(result(meta, visit)), ...rest]
}

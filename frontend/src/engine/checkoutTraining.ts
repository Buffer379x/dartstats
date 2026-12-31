import type { GameMode } from './mode'
import { EngineError, type CheckoutTrainingConfig, type SideState, type X01Config } from './types'
import { x01 } from './x01'

interface CheckoutSideState {
  points: number
  task: NonNullable<SideState['task']>
  /** Darts thrown in this attempt. */
  darts: number
}

const isCount = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

const start = (config: CheckoutTrainingConfig, number: number, target: number): CheckoutSideState['task'] => ({
  number,
  target,
  rest: target,
  visits: config.visits,
})

export const checkoutTraining: GameMode<CheckoutTrainingConfig, CheckoutSideState> = {
  solo: true,
  validate(config) {
    const { program, targets, attempts, visits, out } = config
    const valid =
      ['catch40', 'ladder', 'fixed', 'random'].includes(program) &&
      Array.isArray(targets) && targets.length >= 1 && targets.length <= 100 &&
      targets.every((t) => isCount(t, 2, 501)) &&
      (program !== 'ladder' || targets.length === 1) &&
      isCount(attempts, 1, 100) && isCount(visits, 1, 10) &&
      ['straight', 'double', 'master'].includes(out)
    if (!valid) throw new EngineError('invalid_config')
  },
  initial: (config) => ({ points: 0, task: start(config, 1, config.targets[0]), darts: 0 }),
  apply(sides, index, visit, config) {
    const { points, task, darts } = sides[index]
    const rules: X01Config = { mode: 'x01', start: task.target, in: 'straight', out: config.out, format: config.format }
    const { result } = x01.apply([{ points: task.rest, opened: true }], 0, visit, rules)
    const thrown = darts + result.dartsThrown
    const hit = result.checkout !== null
    if (!hit && task.visits > 1) {
      return {
        own: { points, task: { ...task, rest: result.after, visits: task.visits - 1 }, darts: thrown },
        sides: null,
        winner: null,
        result,
      }
    }

    let total = points
    let target = config.targets[task.number % config.targets.length]
    if (config.program === 'ladder') {
      target = hit ? Math.min(501, task.target + 1) : Math.max(config.targets[0], task.target - 1)
      if (hit) total = Math.max(points, task.target)
    } else if (hit) {
      total += config.program !== 'catch40' ? 1 : thrown <= 2 ? 3 : thrown === 3 ? 2 : 1
    }
    const done = task.number === config.attempts
    return {
      own: { points: total, task: done ? { ...task, rest: result.after, visits: 0 } : start(config, task.number + 1, target), darts: 0 },
      sides: null,
      winner: done ? 'self' : null,
      result,
    }
  },
  view: ({ points, task }) => ({ points, opened: true, marks: null, task }),
}

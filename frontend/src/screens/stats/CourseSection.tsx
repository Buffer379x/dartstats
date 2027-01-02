import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MatchMeta } from '../../api/types'
import type { MatchState } from '../../engine'
import { CourseChart } from '../../ui/Charts'
import { fmtInt } from '../../ui/format'
import { sideDisplayName } from '../../ui/matchHelpers'
import { Section, SelectInput } from '../../ui/primitives'
import { coursesOf, goalOf } from './course'

/** How the points of everybody came together in one leg, the latest unless another one is chosen. */
export function CourseSection({ meta, state }: { meta: Pick<MatchMeta, 'config' | 'sides'>; state: MatchState }) {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState<string | null>(null)
  const { config } = meta
  const courses = useMemo(() => coursesOf(config, state), [config, state])
  const idOf = (c: { set: number; leg: number }) => `${c.set}/${c.leg}`
  const course = courses.find((c) => idOf(c) === chosen) ?? courses.at(-1)
  if (!course) return null

  const title = t(config.mode === 'clock' ? 'stats.courseTargets' : 'stats.courseTitle')
  return (
    <Section title={title} topic="scoring">
      {courses.length > 1 ? (
        <SelectInput aria-label={t('stats.courseLeg')} value={idOf(course)} onChange={(e) => setChosen(e.target.value)}>
          {courses.map((c) => (
            <option key={idOf(c)} value={idOf(c)}>
              {config.format.sets > 1 ? t('match.setLeg', { set: c.set, leg: c.leg }) : t('match.leg', { leg: c.leg })}
            </option>
          ))}
        </SelectInput>
      ) : null}
      <CourseChart
        key={idOf(course)}
        title={title}
        series={course.sides.map((points, i) => ({ name: sideDisplayName(meta.sides[i]), points }))}
        goal={goalOf(config)}
        roundLabel={(round) => (round === 0 ? t('stats.courseStart') : t('match.round', { round }))}
        note={config.mode === 'x01' ? (points) => t('stats.courseRest', { rest: fmtInt(config.start - points) }) : undefined}
      />
    </Section>
  )
}

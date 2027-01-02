import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import '../i18n'
import { CourseChart } from './Charts'

afterEach(cleanup)
const lines = () => document.querySelectorAll('.chart-svg path')

it('shows everybody in a line of their own, and each of them can be hidden but the last', () => {
  render(<CourseChart title="Verlauf" goal={301} roundLabel={(round) => `R${round}`} note={(points) => `Rest ${301 - points}`}
    series={[{ name: 'Ada', points: [0, 60, 301] }, { name: 'Ben', points: [0, 45] }, { name: 'Cleo', points: [0] }]} />)
  const styles = [...lines()].map((line) => `${line.getAttribute('stroke')} ${line.getAttribute('stroke-dasharray')}`)
  expect(new Set(styles).size).toBe(3)

  const chart = screen.getByRole('img', { name: 'Verlauf' })
  fireEvent.keyDown(chart, { key: 'ArrowRight' })
  fireEvent.keyDown(chart, { key: 'ArrowRight' })
  const tip = document.querySelector<HTMLElement>('.chart-tip')!
  expect(tip).toHaveTextContent('R1Ada60Rest 241Ben45Rest 256')
  // Cleo has not thrown yet. That is not a round without points.
  expect(tip).not.toHaveTextContent('Cleo')
  expect(within(screen.getByRole('table', { name: 'Verlauf' })).getByRole('row', { name: /^R2/ })).toHaveTextContent('R2301, Rest 0––')

  fireEvent.click(screen.getByRole('button', { name: 'Ada' }))
  // The others keep their colour.
  expect([...lines()].map((line) => line.getAttribute('stroke'))).toEqual(['var(--chart-2)', 'var(--chart-3)'])
  fireEvent.click(screen.getByRole('button', { name: 'Ben' }))
  expect(screen.getByRole('button', { name: 'Cleo' })).toBeDisabled()
})

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '../i18n'
import { fieldBeside } from './board'
import { PeriodBarChart } from './Charts'

describe('looking at figures with the keyboard', () => {
  it('walks over the board', () => {
    const walk = (code: string, key: string, number = 20) => fieldBeside(code, key, number)?.code
    expect(walk('T20', 'ArrowRight')).toBe('T1')
    expect(walk('T20', 'ArrowLeft')).toBe('T5')
    expect(walk('T20', 'ArrowUp')).toBe('S20')
    expect(walk('D20', 'ArrowUp')).toBe('D20')
    expect(walk('T20', 'ArrowDown')).toBe('SB')
    expect(walk('SB', 'ArrowDown')).toBe('DB')
    expect(walk('DB', 'ArrowDown')).toBe('DB')
    // Back out of the bull at the number from before.
    expect(walk('SB', 'ArrowUp', 7)).toBe('T7')
    expect(walk('M', 'ArrowDown', 7)).toBe('D7')
    expect(walk('T20', 'Enter')).toBeUndefined()
  })

  it('goes from one bar to the next', () => {
    const periods = [3, 5, 8].map((n) => ({ date: `2026-01-0${n}`, amount: n, note: `${n} min` }))
    render(<PeriodBarChart title="Time" amountTitle="Minutes" periods={periods} dateLabel={(d) => d} axisLabel={(d) => d} />)
    const chart = screen.getByRole('img', { name: 'Time' })
    const shown = () => document.querySelector('.chart-tip b')?.textContent
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(shown()).toBe('8 min')
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(shown()).toBe('5 min')
    fireEvent.keyDown(chart, { key: 'Home' })
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(shown()).toBe('3 min')
    fireEvent.blur(chart)
    expect(shown()).toBeUndefined()
  })
})

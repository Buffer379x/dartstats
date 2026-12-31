import { act, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useLayout } from './layout'

const Show = ({ id }: { id: string }) => <span data-testid={id}>{useLayout()}</span>

it('tells every component about a new size', () => {
  render(<><Show id="a" /><Show id="b" /></>)
  for (const [width, layout] of [[800, 'tablet'], [400, 'phone']] as const) {
    act(() => {
      window.innerWidth = width
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByTestId('a').textContent).toBe(layout)
    expect(screen.getByTestId('b').textContent).toBe(layout)
  }
})

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { Modal } from './Modal'
import { Setting } from './primitives'

beforeEach(() => i18n.changeLanguage('de'))

it('explains behind a question mark, and closes without closing the dialog it is in', async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  render(
    <Modal open title="Dialog" onClose={onClose}>
      <Setting label="Eingabe" hint="Womit ein Match beginnt.">
        <button type="button">An</button>
      </Setting>
    </Modal>,
  )
  const mark = screen.getByRole('button', { name: 'Eingabe: Erklärung' })
  expect(screen.queryByText('Womit ein Match beginnt.')).toBeNull()
  await user.click(mark)
  expect(screen.getByText('Womit ein Match beginnt.')).toBeInTheDocument()
  expect(mark).toHaveAccessibleDescription('Womit ein Match beginnt.')
  await user.keyboard('{Escape}')
  expect(screen.queryByText('Womit ein Match beginnt.')).toBeNull()
  expect(onClose).not.toHaveBeenCalled()
  await user.click(mark)
  await user.click(screen.getByRole('button', { name: 'An' }))
  expect(screen.queryByText('Womit ein Match beginnt.')).toBeNull()
  await user.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledOnce()
})

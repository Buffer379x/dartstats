import { expect, test } from '@playwright/test'
import { choosePeriod, expectNoSidewaysScroll, signIn } from './helpers'

test('figures over time, darts at a double and the heatmap of two players', async ({ page }) => {
  await signIn(page)
  await page.goto('/stats')
  const lead = page.locator('.section').filter({ has: page.locator('.lead') })
  await expect(lead).toBeVisible()
  await choosePeriod(page, 'Gesamt')

  await lead.getByRole('button', { name: 'Finish' }).click()
  await expect(lead.getByRole('heading', { name: 'Checkout-Quote' })).toBeVisible()
  // The demo matches cover months, a day has too few attempts for a rate.
  await expect(lead.getByText(/^Je (Woche|Monat) zusammengefasst$/)).toBeVisible()
  await expect(lead.locator('.lead-value')).toHaveText(/%$/)

  const heatmap = page.locator('.heatmap-section')
  const field = page.getByTestId('heatmap-field')
  await expect(field).toContainText('Häufigstes Feld')
  await heatmap.getByRole('button', { name: 'Wurf aufs Doppel' }).click()
  await heatmap.getByLabel('Doppel', { exact: true }).selectOption('16')
  const board = heatmap.locator('.heatmap-board svg')
  const size = (await board.boundingBox())!.width
  const angle = (234 * Math.PI) / 180
  const at = (radius: number) => ({ position: { x: (200 + radius * Math.sin(angle)) * (size / 400), y: (200 - radius * Math.cos(angle)) * (size / 400) } })
  // The 16 is at the left below the middle: its large single field, then its double ring.
  await board.click(at(118))
  await expect(field.locator('.fig')).toHaveText('S16')
  await board.click(at(149))
  await expect(field.locator('.fig')).toHaveText('D16')
  await expectNoSidewaysScroll(page)

  const filter = page.getByRole('button', { name: 'Filter', exact: true })
  const phone = await filter.isVisible()
  if (phone) await filter.click()
  await page.getByLabel('Vergleichen mit').selectOption({ label: 'Ben' })
  if (phone) await page.getByRole('button', { name: 'Anzeigen' }).click()
  await heatmap.getByRole('button', { name: 'Ben' }).click()
  await expect(heatmap.locator('.ring').first().locator('.ring-rate')).toHaveCount(2)
  await expectNoSidewaysScroll(page)
})

test('two days make a period, with the pointer and with the keyboard', async ({ page }) => {
  await signIn(page)
  await page.goto('/stats')
  const field = page.getByRole('button', { name: /^Zeitraum: / })
  await field.click()
  const dialog = page.getByRole('dialog', { name: 'Zeitraum' })
  await dialog.getByRole('button', { name: 'Ein Monat zurück' }).click()
  const days = dialog.getByRole('gridcell').getByRole('button')
  // The later one first: the order does not matter.
  await days.nth(19).click()
  await expect(dialog.getByRole('status')).toContainText('20.')
  await expectNoSidewaysScroll(page)
  await days.nth(9).click()
  await expect(dialog).toBeHidden()
  await expect(field).toHaveAccessibleName(/10\..*20\./)

  await field.click()
  // The keyboard begins at the last day of the period.
  await days.nth(19).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(field).toHaveAccessibleName(/21\..*28\./)
  await expect(field).toBeFocused()
  await field.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('a best value leads to its match', async ({ page }) => {
  await signIn(page)
  await page.goto('/stats')
  const line = page.locator('.stat-line').filter({ hasText: 'Bestes Match' })
  await line.getByRole('link').click()
  await expect(page).toHaveURL(/\/history\?match=/)
})

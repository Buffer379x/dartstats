import { expect, test } from '@playwright/test'
import { expectNoSidewaysScroll, signIn } from './helpers'

test('figures over time, darts at a double and the heatmap of two players', async ({ page }) => {
  await signIn(page)
  await page.goto('/stats')
  const all = page.getByRole('button', { name: 'Gesamt', exact: true })
  const lead = page.locator('.lead')
  await expect(lead).toBeVisible()
  if (await all.isVisible()) await all.click()
  else await page.getByLabel('Zeitraum').selectOption('all')

  await lead.getByRole('button', { name: 'Finish' }).click()
  await expect(lead.getByText('Checkout-Quote', { exact: true })).toBeVisible()
  // The demo matches cover months, a day has too few attempts for a rate.
  await expect(lead.getByText(/^Je (Woche|Monat) zusammengefasst$/)).toBeVisible()
  await expect(lead.locator('.lead-value')).toHaveText(/%$/)

  const heatmap = page.locator('.heatmap-section')
  const field = page.getByTestId('heatmap-field')
  await expect(field).toContainText('Häufigstes Feld')
  await heatmap.getByRole('button', { name: 'Wurf aufs Doppel' }).click()
  await heatmap.getByLabel('Doppel', { exact: true }).selectOption('16')
  // Inside the double ring of the 16, at the left below the middle.
  const board = heatmap.locator('svg').first()
  const size = (await board.boundingBox())!.width
  const angle = (234 * Math.PI) / 180
  await board.click({ position: { x: (200 + 149 * Math.sin(angle)) * (size / 400), y: (200 - 149 * Math.cos(angle)) * (size / 400) } })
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

test('a best value leads to its match', async ({ page }) => {
  await signIn(page)
  await page.goto('/stats')
  const line = page.locator('.stat-line').filter({ hasText: 'Bestes Match' })
  await line.getByRole('link').click()
  await expect(page).toHaveURL(/\/history\?match=/)
})

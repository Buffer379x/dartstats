import { expect, test } from '@playwright/test'
import { expectNoSidewaysScroll, signIn } from './helpers'

// Otherwise the figures would come past the test.
test.use({ serviceWorkers: 'block' })

test('a recommendation fills in the training', async ({ page }) => {
  await signIn(page)
  // The demo data shows nothing striking, so the figures come from here.
  await page.route('**/stats?*mode=x01*', async (route) => {
    const response = await route.fetch()
    const stats = await response.json()
    await route.fulfill({
      response,
      json: {
        ...stats,
        x01: { ...stats.x01, visits: 200, average: 60, first9: 65 },
        checkout: { ...stats.checkout, recordedHits: 9, recordedAttempts: 90, doubles: [{ segment: 16, hits: 1, attempts: 40, darts: {} }, { segment: 20, hits: 8, attempts: 50, darts: {} }] },
        darts: {},
      },
    })
  })
  await page.goto('/training')
  await expect(page.getByText('D16 getroffen: 1 von 40. Die anderen Doubles: 16 %.')).toBeVisible()
  await expectNoSidewaysScroll(page)
  const double = page.getByRole('button', { name: /D16 getroffen/ })
  await expect(double).toHaveAttribute('aria-pressed', 'false')
  await double.click()
  await expect(double).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Ziel', { exact: true })).toHaveValue('16')
  await page.getByRole('button', { name: /Checkout-Quote 10 %/ }).click()
  await expect(double).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Training starten' }).click()
  await expect(page).toHaveURL(/\/match\//)
})

test('a training of one’s own is saved, changed and removed', async ({ page }) => {
  await signIn(page)
  await page.goto('/training')
  await page.getByRole('button', { name: 'Zielübung', exact: true }).click()
  await page.getByLabel('Ziel', { exact: true }).selectOption('own')
  // It begins with the target from before.
  await expect(page.getByRole('button', { name: '20 entfernen' })).toBeVisible()
  await page.getByLabel('Ziel hinzufügen').selectOption('D16')
  await page.getByLabel('Ziel hinzufügen').selectOption('SB')
  await page.getByRole('button', { name: 'Als Programm speichern' }).click()
  await page.getByLabel('Name').fill('Aufwärmen')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  const program = page.getByRole('button', { name: /^Aufwärmen/ })
  await expect(program).toHaveAttribute('aria-pressed', 'true')
  await expect(program).toContainText('Ziel T20, D16, 25/Bull')
  await expectNoSidewaysScroll(page)

  await page.reload()
  await expect(program).toHaveAttribute('aria-pressed', 'false')
  await program.click()
  await expect(program).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'D16 entfernen' }).click()
  await page.getByRole('button', { name: 'Als Programm speichern' }).click()
  await expect(page.getByLabel('Name')).toHaveValue('Aufwärmen')
  await expect(page.getByText('Ersetzt das gespeicherte Programm')).toBeVisible()
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(program).toContainText('Ziel T20, 25/Bull')

  await page.getByRole('button', { name: 'Programm bearbeiten' }).click()
  await page.getByRole('button', { name: 'Programm entfernen' }).click()
  await expect(program).toBeHidden()
})

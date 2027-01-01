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

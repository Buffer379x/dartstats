import { expect, type Page } from '@playwright/test'

export const PASSWORD = 'dartstats-demo'

export async function signIn(page: Page, username = 'ada'): Promise<void> {
  await page.goto('/')
  await page.getByLabel('Benutzername').fill(username)
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page.getByRole('navigation')).toBeVisible()
}

/** Straight in, double out, against the guest Cleo. Returns the match address. */
export async function startMatch(page: Page, start = '301', legs = 1): Promise<string> {
  // The setup screen remembers the last line-up of this browser.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key === 'dartstats.last-setup') localStorage.removeItem(key)
  })
  await page.goto('/play')
  await page.getByRole('button', { name: start, exact: true }).click()
  await page.locator('.player-pool').getByRole('button', { name: /^Cleo/ }).click()
  for (let i = 3; i > legs; i--) await page.getByRole('button', { name: 'Legs -' }).click()
  await page.getByRole('button', { name: 'Match starten' }).click()
  await expect(page).toHaveURL(/\/match\//)
  await expect(score(page, 0)).toHaveText(start)
  return page.url()
}

export async function enter(page: Page, total: number): Promise<void> {
  for (const digit of String(total)) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('button', { name: 'OK', exact: true }).click()
}

/** Darts used and double attempts, asked when a double was in reach. */
export async function confirmDetails(page: Page): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: 'Bestätigen' }).click()
}

export const score = (page: Page, side: number) => page.getByTestId(`score-${side}`)

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

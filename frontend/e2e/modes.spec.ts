import { expect, test, type Page } from '@playwright/test'
import { expectNoSidewaysScroll, inputMode, score, signIn } from './helpers'

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

async function visit(page: Page, ...darts: string[]): Promise<void> {
  for (const dart of darts) await press(page, dart)
}

async function against(page: Page, mode: string): Promise<void> {
  await page.goto('/play')
  await press(page, mode)
  // The players have to be there before it can be told whether Cleo still has to be added.
  await expect(page.locator('.player-pool').getByRole('button').first()).toBeVisible()
  const cleo = page.locator('.player-pool').getByRole('button', { name: /^Cleo/ })
  if (await cleo.isVisible()) await cleo.click()
}

test('Shanghai: keys of the round, points with every dart, finished by a Shanghai', async ({ page }) => {
  await signIn(page)
  await against(page, 'Shanghai')
  await press(page, 'Match starten')
  await expect(page.getByText('Runde 1/7')).toBeVisible()

  await press(page, 'T1')
  await expect(score(page, 0)).toHaveText('3')
  await visit(page, 'Daneben', 'Daneben')
  await visit(page, 'Daneben', 'Daneben', 'Daneben')
  await expect(page.getByText('Runde 2/7')).toBeVisible()
  await expectNoSidewaysScroll(page)

  await visit(page, '2', 'D2', 'T2')
  await expect(page.getByText('Ada gewinnt das Match')).toBeVisible()
  await expect(page.locator('.summary-score')).toHaveText('15 : 0')
  await press(page, 'Zur Startseite')
  await expect(page.getByRole('button', { name: /gegen Cleo.*15:0/ }).first()).toBeVisible()
})

test('Killer: numbers are drawn, a rematch draws again', async ({ page }) => {
  await signIn(page)
  await against(page, 'Killer')
  await press(page, 'Match starten')
  await expect(score(page, 0)).toHaveText('3')
  const own = page.getByRole('button', { name: /^D\d+, Ada$/ })
  const other = page.getByRole('button', { name: /^D\d+, Cleo$/ })
  await own.click()
  await other.click()
  await expect(score(page, 1)).toHaveText('2')
  await other.click()
  await visit(page, 'Daneben', 'Daneben', 'Daneben')
  // The last life ends the leg, whatever darts are left.
  await other.click()
  await expect(page.getByText('Ada gewinnt das Match')).toBeVisible()
  await press(page, 'Revanche')
  await expect(score(page, 0)).toHaveText('3')
  await expect(page.getByRole('button', { name: /^D\d+, Cleo$/ })).toBeVisible()
})

test('High Score takes sums and counts up', async ({ page }) => {
  await signIn(page)
  await against(page, 'High Score')
  await page.getByRole('button', { name: '5', exact: true }).click()
  await press(page, 'Match starten')
  await inputMode(page, 'Summe')
  await press(page, '100')
  await expect(score(page, 0)).toHaveText('100')
  await expect(page.getByRole('button', { name: 'Bust' })).toHaveCount(0)
  await inputMode(page, 'Einzeldarts')
  await press(page, '20')
  await expect(score(page, 1)).toHaveText('20')
})

test('training program: result, personal best and statistics', async ({ page }) => {
  await signIn(page)
  await page.goto('/training')
  await press(page, 'Zielübung')
  await page.getByRole('button', { name: '10', exact: true }).click()
  await press(page, 'Training starten')
  for (let round = 0; round < 10; round++) {
    await expect(page.getByText(`Runde ${round + 1}/10`)).toBeVisible()
    await visit(page, 'T20', 'Daneben', 'Daneben')
  }
  await expect(page.getByTestId('own-result')).toContainText('10')
  await expectNoSidewaysScroll(page)
  await press(page, 'Zur Startseite')

  await page.goto('/training')
  await press(page, 'Zielübung')
  await page.getByRole('button', { name: '10', exact: true }).click()
  await expect(page.getByTestId('program-best')).toContainText(/Bestwert: \d+ \(heute\)/)

  await page.goto('/stats')
  await page.getByText('Ziel T20').click()
  await expect(page.locator('.program[open]').getByText(/^\d+,\d\s%$/)).toBeVisible()
  await expectNoSidewaysScroll(page)
})

test('checkout training goes on to the next score', async ({ page }) => {
  await signIn(page)
  await page.goto('/training')
  await press(page, 'Checkout')
  await press(page, 'Training starten')
  await expect(score(page, 0)).toHaveText('61')
  await expect(page.getByText('Versuch 1/40')).toBeVisible()
  await visit(page, 'Triple', 'T15', 'Double', 'D8')
  await expect(score(page, 0)).toHaveText('62')
  await expect(page.getByText('Versuch 2/40')).toBeVisible()
  await visit(page, 'Miss', 'Miss', 'Miss')
  await expect(page.getByText('Versuch 2/40')).toBeVisible()
  await visit(page, 'Miss', 'Miss', 'Miss')
  await expect(score(page, 0)).toHaveText('63')
})

import { expect, test, type Page } from '@playwright/test'
import { confirmDetails, enter, expectNoSidewaysScroll, inputMode, score, signIn } from './helpers'

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const row = (page: Page, name: string) => page.locator('.board-row').filter({ hasText: name })

/** 101 with Ada, Cleo and Ben, entered as sums. */
async function startWithPlaces(page: Page): Promise<void> {
  await page.goto('/play')
  await press(page, 'X01')
  await page.getByLabel('Startwert').fill('101')
  for (const name of ['Cleo', 'Ben']) {
    await page.locator('.player-pool').getByRole('button', { name: new RegExp(`^${name}`) }).click()
  }
  await page.getByRole('switch', { name: 'Plätze ausspielen' }).click()
  await press(page, 'Match starten')
  await expect(score(page, 0)).toHaveText('101')
  await inputMode(page, 'Summe')
}

test('the others play on for places after the win', async ({ page }) => {
  await signIn(page)
  await startWithPlaces(page)
  await enter(page, 101)
  await confirmDetails(page)
  await expect(page.getByText('1. Platz für Ada')).toBeVisible()
  await expect(row(page, 'Ada')).toContainText('1.')
  await expectNoSidewaysScroll(page)
  await enter(page, 1)
  await enter(page, 1)
  // Ada is done, so it is Cleo's turn again.
  await enter(page, 1)
  await expect(score(page, 1)).toHaveText('99')
  await expect(page.getByText('Ada gewinnt das Match')).toBeHidden()
  await enter(page, 100)
  await confirmDetails(page)
  await expect(page.getByText('Ada gewinnt das Match')).toBeVisible()
  await expect(page.locator('.ranking li')).toHaveText(['1.Ada', '2.Ben', '3.Cleo'])
  await expectNoSidewaysScroll(page)
})

test('ending it early keeps the win, and undo goes on', async ({ page }) => {
  await signIn(page)
  await startWithPlaces(page)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await expect(page.getByRole('button', { name: 'Beenden, ohne die übrigen Plätze' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await enter(page, 101)
  await confirmDetails(page)
  const end = async () => {
    await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await press(page, 'Beenden, ohne die übrigen Plätze')
  }
  await end()
  await expect(page.locator('.ranking li')).toHaveText(['1.Ada', '–Cleo', '–Ben'])
  await press(page, 'Rückgängig')
  await expect(score(page, 1)).toHaveText('101')
  await end()
  await press(page, 'Zur Startseite')
  await expect(page.getByRole('button', { name: /Ada, Cleo, Ben.*Sieg/ }).first()).toBeVisible()
})

test('the record against an opponent stands first once one is chosen', async ({ page }) => {
  await signIn(page)
  await page.goto('/stats')
  const table = page.getByRole('table').filter({ hasText: 'Bilanz' })
  await table.getByRole('button').first().click()
  const versus = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Direkter Vergleich' }) })
  await expect(versus.locator('.versus-score')).toHaveText(/^\d+:\d+$/)
  await expect(versus.getByText('X01', { exact: false }).first()).toBeVisible()
  await expectNoSidewaysScroll(page)
  await versus.locator('.match-row').first().click()
  await expect(page).toHaveURL(/\/history\?match=/)
})

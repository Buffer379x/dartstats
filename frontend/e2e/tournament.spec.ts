import { expect, test, type Page } from '@playwright/test'
import { confirmDetails, enter, expectNoSidewaysScroll, inputMode, score, signIn } from './helpers'

async function enterName(page: Page, name: string): Promise<void> {
  await page.goto('/tournaments/new')
  await page.getByLabel('Name', { exact: true }).fill(name)
}

async function add(page: Page, ...names: string[]): Promise<void> {
  for (const name of names) await page.locator('.player-pool').getByRole('button', { name: new RegExp(`^${name}`) }).click()
}

const fixture = (page: Page, a: string, b: string) => page.getByRole('button', { name: new RegExp(`${a}.*${b}`) })

/** A phone shows one round, larger screens all of them. */
async function round(page: Page, name: string): Promise<void> {
  const tab = page.getByRole('group', { name: 'Runden' }).or(page.getByRole('radiogroup', { name: 'Runden' }))
  if (await tab.isVisible()) await tab.getByText(name, { exact: true }).click()
}

test('knockout: the winner of a match goes on, a walkover too', async ({ page }) => {
  await signIn(page)
  await enterName(page, 'Kellerpokal')
  await page.getByRole('button', { name: '301', exact: true }).click()
  await page.getByRole('button', { name: 'Legs -' }).click()
  await add(page, 'Cleo', 'Dimitri')
  await expect(page.getByText('2 Matches')).toBeVisible()
  await add(page, 'Eleni')
  await page.getByLabel('Spiel um Platz 3').click()
  await expect(page.getByText('4 Matches')).toBeVisible()
  await expectNoSidewaysScroll(page)
  await page.getByRole('button', { name: 'Turnier anlegen' }).click()

  await expect(page.getByRole('heading', { name: 'Kellerpokal' })).toBeVisible()
  await expect(page.getByText(/Noch 4 Matches/)).toBeVisible()
  await expectNoSidewaysScroll(page)

  await fixture(page, 'Cleo', 'Dimitri').click()
  await page.getByRole('button', { name: 'Ohne Spiel entscheiden' }).click()
  await page.getByRole('button', { name: 'Dimitri kampflos weiter' }).click()
  await expect(page.getByText(/Noch 3 Matches/)).toBeVisible()

  // The first throw goes to the second of the pair. Sides of the bracket stay as they are.
  await round(page, 'Halbfinale')
  await fixture(page, 'Ada', 'Eleni').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Eleni', exact: true }).click()
  await expect(page).toHaveURL(/\/match\//)
  await expect(score(page, 0)).toHaveText('301')
  await inputMode(page, 'Summe')
  for (const total of [60, 180]) await enter(page, total)
  await enter(page, 60)
  await enter(page, 121)
  await confirmDetails(page)
  await expect(page.getByText('Ada gewinnt das Match')).toBeVisible()
  await page.getByRole('button', { name: 'Zum Turnier' }).click()

  await expect(page.getByText(/Noch 2 Matches/)).toBeVisible()
  await round(page, 'Finale')
  await expect(fixture(page, 'Ada', 'Dimitri')).toBeVisible()
  await expect(fixture(page, 'Eleni', 'Cleo')).toBeVisible()
  await expectNoSidewaysScroll(page)
})

test('league: the table follows the results', async ({ page }) => {
  await signIn(page)
  await enterName(page, 'Jeder gegen jeden')
  await page.getByText('Jeder gegen jeden', { exact: true }).click()
  await add(page, 'Cleo', 'Dimitri')
  await expect(page.getByText('3 Matches')).toBeVisible()
  await page.getByLabel('Hin- und Rückspiel').click()
  await expect(page.getByText('6 Matches')).toBeVisible()
  await page.getByLabel('Hin- und Rückspiel').click()
  await page.getByRole('button', { name: 'Turnier anlegen' }).click()

  await expect(page.getByRole('table')).toBeVisible()
  await fixture(page, 'Cleo', 'Dimitri').or(fixture(page, 'Dimitri', 'Cleo')).click()
  await page.getByRole('button', { name: 'Ohne Spiel entscheiden' }).click()
  await page.getByRole('button', { name: 'Cleo gewinnt kampflos' }).click()
  await expect(page.getByRole('row').nth(1)).toContainText('Cleo')
  await expectNoSidewaysScroll(page)

  await page.getByRole('button', { name: 'Turnier löschen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click()
  await expect(page).toHaveURL(/\/tournaments$/)
  await expect(page.getByText('Neues Turnier')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Jeder gegen jeden/ })).toHaveCount(0)
})

import { expect, test, type Page } from '@playwright/test'
import { choosePlayers, enter, expectNoSidewaysScroll, inputMode, score, signIn } from './helpers'

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const chip = (page: Page) => page.locator('.player-pool').getByRole('button', { name: /^Dart Bot/ })

/** Ada against the bot in sums. */
async function startWithBot(page: Page, mode = '501'): Promise<void> {
  await choosePlayers(page, 'Ada')
  await press(page, mode)
  await chip(page).click()
  await press(page, 'Match starten')
  await expect(score(page, 0)).toHaveText(mode === '501' ? '501' : '0')
}

test('the bot answers by itself, and undo gives the own visit back', async ({ page }) => {
  await signIn(page)
  await startWithBot(page)
  await inputMode(page, 'Summe')
  await enter(page, 60)
  await expect(page.locator('.bot')).toBeVisible()
  await expectNoSidewaysScroll(page)
  // Its darts count down one by one, and nobody has to do anything.
  await expect(page.locator('.bot .slot-filled')).toHaveCount(3)
  await expect(page.locator('.bot')).toBeHidden()
  await expect(score(page, 1)).not.toHaveText('501')
  const answer = await score(page, 1).textContent()

  await press(page, 'Rückgängig')
  await expect(score(page, 0)).toHaveText('501')
  await expect(score(page, 1)).toHaveText('501')
  // The same visit once more: taking back does not make the bot throw again until it suits.
  await enter(page, 60)
  await press(page, 'Überspringen')
  await expect(score(page, 1)).toHaveText(answer!)

  // While it throws, the own visit can be taken back too.
  await enter(page, 45)
  await expect(score(page, 0)).toHaveText('396')
  await page.locator('.bot').getByRole('button', { name: 'Rückgängig' }).click()
  await expect(score(page, 0)).toHaveText('441')
  await expect(score(page, 1)).toHaveText(answer!)
})

test('a reload in the middle of its visit changes nothing', async ({ page }) => {
  await signIn(page)
  await startWithBot(page)
  await inputMode(page, 'Summe')
  await enter(page, 26)
  await expect(page.locator('.bot .slot-filled').first()).toBeVisible()
  const first = await page.locator('.bot .slot').first().textContent()
  await page.reload()
  await expect(page.locator('.bot .slot').first()).toHaveText(first!)
  await press(page, 'Überspringen')
  await expect(score(page, 0)).toHaveText('475')
  await expect(page.locator('.bot')).toBeHidden()
})

test('the strength can be chosen, and the match counts as training', async ({ page }) => {
  await signIn(page)
  await choosePlayers(page, 'Ada')
  await press(page, 'High Score')
  await press(page, '5')
  await chip(page).click()
  await press(page, 'Stärke des Dart Bots: Erklärung')
  await expect(page.getByText('Average etwa 43', { exact: false })).toBeVisible()
  await press(page, 'Stärke des Dart Bots +')
  await expect(page.locator('.lineup-name', { hasText: 'Dart Bot 5' })).toBeVisible()
  await expectNoSidewaysScroll(page)
  // Without a person there is no match.
  await press(page, 'Ada entfernen')
  await expect(page.getByRole('button', { name: 'Match starten' })).toBeDisabled()
  await page.locator('.player-pool').getByRole('button', { name: /^Ada/ }).click()
  await press(page, 'Match starten')
  // The bot stands first now and begins.
  await inputMode(page, 'Summe')
  for (let round = 0; round < 5; round++) {
    await press(page, 'Überspringen')
    await enter(page, round === 0 ? 180 : 100)
  }
  const result = page.locator('.summary')
  await expect(result.getByText(/(Ada|Dart Bot 5) gewinnt das Match/)).toBeVisible()
  await expectNoSidewaysScroll(page)
  await press(page, 'Rückgängig')
  await expect(score(page, 1)).toHaveText('480')
  await enter(page, 100)

  await press(page, 'Revanche')
  await expect(score(page, 0)).toHaveText('0')
  await expect(page.getByText('Dart Bot 5').first()).toBeVisible()
  await page.goto('/history')
  const row = page.locator('.match-row', { hasText: 'gegen Dart Bot 5' }).first()
  await expect(row).toBeVisible()
  await page.goto('/training')
  await expect(page.locator('.match-row', { hasText: 'gegen Dart Bot 5' }).first()).toContainText('High Score')
})

test('the bot is offered with the other players only where a match is set up', async ({ page }) => {
  await signIn(page)
  await startWithBot(page, 'Cricket')
  await page.goto('/players')
  await expect(page.getByText('Cleo').first()).toBeVisible()
  await expect(page.getByText('Dart Bot')).toHaveCount(0)
})

test('visits of the bot cannot be corrected', async ({ page }) => {
  await signIn(page)
  await startWithBot(page)
  await inputMode(page, 'Summe')
  await enter(page, 60)
  await press(page, 'Überspringen')
  await expect(page.locator('.bot')).toBeHidden()
  const history = page.getByRole('button', { name: 'Verlauf', exact: true })
  if (await history.isVisible()) await history.click()
  await expect(page.locator('button.visit').first()).toContainText('60')
  await expect(page.locator('button.visit').filter({ visible: true })).toHaveCount(1)
  await expect(page.locator('div.visit').filter({ visible: true })).toHaveCount(1)
})

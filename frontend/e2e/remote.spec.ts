import { expect, test } from '@playwright/test'
import { confirmDetails, enter, expectNoSidewaysScroll, inputMode, score, signIn } from './helpers'

test('two people in different places take turns on their own devices', async ({ page, browser, baseURL }) => {
  test.slow()
  await signIn(page)
  await page.goto('/play')
  await page.getByRole('button', { name: '301', exact: true }).click()
  // Whoever played last time is not part of this.
  for (const name of ['Ben', 'Cleo']) {
    const remove = page.getByRole('button', { name: `${name} entfernen` })
    if (await remove.isVisible()) await remove.click()
  }
  // Found before anybody has been chosen, and it says what is missing.
  await page.getByLabel('Remote-Match').click()
  await expect(page.getByText(/braucht mindestens zwei Spieler mit eigenem Konto/).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Match starten' })).toBeDisabled()
  await page.locator('.player-pool').getByRole('button', { name: /^Ben/ }).click()
  await expect(page.getByLabel('Remote-Match')).toBeChecked()
  await expectNoSidewaysScroll(page)
  for (let i = 3; i > 1; i--) await page.getByRole('button', { name: 'Legs -' }).click()
  await page.getByRole('button', { name: 'Match starten' }).click()
  await expect(page).toHaveURL(/\/match\//)
  await inputMode(page, 'Summe')

  const context = await browser.newContext({ baseURL: baseURL!, locale: 'de-DE', viewport: { width: 390, height: 844 } })
  const friend = await context.newPage()
  await signIn(friend, 'ben')
  await friend.goto(page.url())
  await expect(friend.getByText('Ada ist dran')).toBeVisible()
  await expectNoSidewaysScroll(friend)

  await enter(page, 180)
  await expect(page.getByText('Ben ist dran')).toBeVisible()
  await expect(score(friend, 0)).toHaveText('121')
  await inputMode(friend, 'Summe')
  await enter(friend, 60)
  await expect(friend.getByText('Ada ist dran')).toBeVisible()
  await expect(score(page, 1)).toHaveText('241')

  // A wrong sum: taken back although the other one is to throw.
  await expect(page.getByRole('button', { name: 'OK', exact: true })).toBeVisible()
  await friend.getByRole('button', { name: 'Letzte Aufnahme zurücknehmen' }).click()
  await expect(score(friend, 1)).toHaveText('301')
  await enter(friend, 45)
  await expect(score(page, 1)).toHaveText('256')

  await expect(page.getByText('Ben ist dran')).toBeHidden()
  await enter(page, 121)
  await confirmDetails(page)
  await expect(page.getByText('Ada gewinnt das Match')).toBeVisible()
  await expect(friend.getByText('Ada gewinnt das Match')).toBeVisible({ timeout: 10_000 })
  // Whoever is second with the rematch gets into the one that has begun.
  await page.getByRole('button', { name: 'Revanche' }).click()
  await expect(page.getByText('Ben ist dran')).toBeVisible()
  // Without doing anything: the other device learns that it has begun.
  await friend.getByRole('button', { name: 'Zur Revanche' }).click()
  await expect(friend).toHaveURL(page.url())
  await expect(friend.getByRole('button', { name: 'Miss', exact: true })).toBeVisible()
  await context.close()
})

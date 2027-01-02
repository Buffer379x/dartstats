import { expect, test } from '@playwright/test'
import { choosePlayers, confirmDetails, enter, expectNoSidewaysScroll, inputMode, score, signIn, startMatch } from './helpers'

test('two people in different places take turns on their own devices', async ({ page, browser, baseURL }) => {
  test.slow()
  await signIn(page)
  await page.goto('/play')
  await page.getByRole('button', { name: '301', exact: true }).click()
  // Found before anybody has been chosen, and it says what is missing.
  await page.getByRole('switch', { name: 'Remote-Match' }).click()
  await expect(page.getByText(/braucht mindestens zwei Spieler mit eigenem Konto/).filter({ visible: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Match starten' })).toBeDisabled()
  for (const name of [/^Ada/, /^Ben/]) await page.locator('.player-pool').getByRole('button', { name }).click()
  await expect(page.getByRole('switch', { name: 'Remote-Match' })).toBeChecked()
  await expectNoSidewaysScroll(page)
  for (let i = 3; i > 1; i--) await page.getByRole('button', { name: 'Legs -' }).click()
  await page.getByRole('button', { name: 'Match starten' }).click()
  await expect(page).toHaveURL(/\/match\//)

  // Nobody throws before the other one has said that they are there.
  await expect(page.getByText('Warten auf Ben')).toBeVisible()
  await expect(page.getByRole('button', { name: 'OK', exact: true })).toBeHidden()
  await expectNoSidewaysScroll(page)

  const context = await browser.newContext({ baseURL: baseURL!, locale: 'de-DE', viewport: { width: 390, height: 844 } })
  const friend = await context.newPage()
  await signIn(friend, 'ben')
  // Said on every screen.
  await friend.goto('/stats')
  await expect(friend.getByText('Ada lädt dich zu einem Match ein')).toBeVisible()
  await expectNoSidewaysScroll(friend)
  await friend.getByRole('button', { name: 'Mitspielen' }).click()
  await expect(friend).toHaveURL(page.url())
  await expect(friend.getByText('Ada ist dran')).toBeVisible()
  await expect(page.getByText('Warten auf Ben')).toBeHidden()
  await inputMode(page, 'Summe')
  await expectNoSidewaysScroll(friend)

  // Written and read while the other one throws.
  await friend.getByRole('button', { name: 'Chat', exact: true }).click()
  await friend.getByLabel('Nachricht').fill('Gut Dart!')
  await friend.getByRole('button', { name: 'Senden' }).click()
  await expect(friend.getByRole('log').getByText('Gut Dart!')).toBeVisible()
  await friend.getByRole('button', { name: 'Schließen' }).click()
  await page.getByRole('button', { name: 'Chat, 1 neue Nachricht' }).click()
  await expect(page.getByRole('log').getByText('Gut Dart!')).toBeVisible()
  await expectNoSidewaysScroll(page)
  await page.getByLabel('Nachricht').fill('Dir auch')
  await page.getByLabel('Nachricht').press('Enter')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Chat', exact: true })).toBeVisible()
  await expect(friend.getByRole('button', { name: 'Chat, 1 neue Nachricht' })).toBeVisible()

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
  // What was written stays with the match.
  await expect(page.getByRole('heading', { name: 'Chat' })).toBeVisible()
  await expect(page.locator('.summary').getByText('Dir auch')).toBeVisible()
  await page.getByRole('button', { name: 'Revanche' }).click()
  await expect(page.getByText('Warten auf Ben')).toBeVisible()
  // Without doing anything: the rematch takes the other one along.
  await expect(friend).toHaveURL(page.url())
  await expect(friend.getByRole('button', { name: 'Miss', exact: true })).toBeVisible()
  await expect(page.getByText('Ben ist dran')).toBeVisible()

  // And so does whoever goes home from the result.
  for (const [who, other, total] of [[friend, 'Ada', 180], [page, 'Ben', 100]] as const) {
    await inputMode(who, 'Summe')
    await enter(who, total)
    await expect(who.getByText(`${other} ist dran`)).toBeVisible()
  }
  await enter(friend, 121)
  await confirmDetails(friend)
  await expect(page.getByText('Ben gewinnt das Match')).toBeVisible({ timeout: 10_000 })
  await friend.getByRole('button', { name: 'Zur Startseite' }).click()
  await expect(page).toHaveURL('/')
  await expect(page.getByText('Match geschlossen')).toBeVisible()
  await context.close()
})

test('a match that somebody declines does not begin', async ({ page, browser, baseURL }) => {
  await signIn(page)
  const invite = async () => {
    await choosePlayers(page, 'Ada', 'Ben')
    await page.getByRole('button', { name: '301', exact: true }).click()
    await page.getByRole('switch', { name: 'Remote-Match' }).click()
    await page.getByRole('button', { name: 'Match starten' }).click()
    await expect(page.getByText('Warten auf Ben')).toBeVisible()
  }
  await invite()
  const friend = await (await browser.newContext({ baseURL: baseURL!, locale: 'de-DE' })).newPage()
  await signIn(friend, 'ben')
  // Put off, it waits on the home screen.
  await friend.getByRole('button', { name: 'Später antworten' }).click()
  await expect(friend.getByRole('heading', { name: 'Offene Anfragen' })).toBeVisible()
  await friend.getByRole('button', { name: 'Ablehnen' }).click()
  await expect(page.getByText('Ben spielt nicht mit')).toBeVisible()
  await expect(friend.getByText('Ada lädt dich zu einem Match ein')).toBeHidden()

  await page.getByRole('button', { name: 'Neu aufstellen' }).click()
  await invite()
  await expect(friend.getByText('Ada lädt dich zu einem Match ein')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Einladung zurückziehen' }).click()
  await expect(page).toHaveURL('/')
  await expect(friend.getByText('Ada lädt dich zu einem Match ein')).toBeHidden({ timeout: 20_000 })
  await friend.context().close()
})

test('a visit counts only after a last look, for whoever wants that', async ({ page }) => {
  await signIn(page)
  const choose = async (name: string) => {
    await page.goto('/profile')
    const option = page.getByRole('group', { name: 'Eingabe bestätigen' }).getByRole('button', { name })
    await option.click()
    await expect(option).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('Gespeichert')).toBeVisible()
  }
  await choose('Immer')
  await startMatch(page, '301', 1, null)
  await inputMode(page, 'Einzeldarts')
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  for (const dart of ['20', '19', '18']) await press(dart)
  const done = page.getByRole('button', { name: 'Fertig' })
  await expect(done).toBeVisible()
  await expectNoSidewaysScroll(page)
  // Meant was the treble 20. It stays the first one.
  await page.getByRole('button', { name: /^Dart 1, .*20, ändern$/ }).click()
  await expect(done).toBeHidden()
  await press('Triple')
  await press('T20')
  await expect(page.locator('.slot').first()).toHaveText('T20')
  await expect(score(page, 0)).toHaveText('204')
  await done.click()
  await expect(done).toBeHidden()
  await expect(score(page, 0)).toHaveText('204')

  // The guest of the same device: whoever enters decides.
  for (let i = 0; i < 3; i++) await press('Miss')
  await done.click()
  for (let i = 0; i < 3; i++) {
    await press('Triple')
    await press('T20')
  }
  await done.click()
  for (let i = 0; i < 3; i++) await press('Miss')
  await done.click()
  await press('Double')
  await press('D12')
  await expect(page.getByText('Damit ist das Match beendet.')).toBeVisible()
  await expectNoSidewaysScroll(page)
  await done.click()
  await expect(page.getByText('Ada gewinnt das Match')).toBeVisible()
  await choose('Aus')
})

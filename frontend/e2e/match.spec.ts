import { expect, test } from '@playwright/test'
import { choosePeriod, confirmDetails, enter, expectNoSidewaysScroll, inputMode, score, signIn, startMatch, untilStored } from './helpers'

test('quick scoring: score, undo, correct, finish, statistics', async ({ page }) => {
  await signIn(page)
  await startMatch(page)

  await enter(page, 180)
  await expect(score(page, 0)).toHaveText('121')
  await enter(page, 60)
  await expect(score(page, 1)).toHaveText('241')

  await page.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(score(page, 1)).toHaveText('301')
  await enter(page, 45)
  await expect(score(page, 1)).toHaveText('256')
  await expectNoSidewaysScroll(page)

  // Correct Ada's first visit: 180 becomes 140, everything after it is recalculated.
  const history = page.getByRole('button', { name: 'Verlauf', exact: true })
  if (await history.isVisible()) await history.click()
  await page.getByRole('button', { name: /Ada.*180/ }).last().click()
  await page.getByRole('spinbutton', { name: 'Summe' }).fill('140')
  await page.getByRole('button', { name: /Korrektur|Speichern/ }).click()
  await expect(score(page, 0)).toHaveText('161')

  await enter(page, 161)
  await confirmDetails(page)
  await expect(page.getByText('Ada gewinnt das Match')).toBeVisible()
  await expectNoSidewaysScroll(page)

  await page.getByRole('button', { name: 'Zur Startseite' }).click()
  await expect(page.getByRole('button', { name: /gegen Cleo.*1:0/ }).first()).toBeVisible()
})

test('impossible totals are refused and an overthrow is a bust', async ({ page }) => {
  await signIn(page)
  await startMatch(page)
  await page.getByRole('button', { name: '1', exact: true }).click()
  await page.getByRole('button', { name: '7', exact: true }).click()
  await page.getByRole('button', { name: '9', exact: true }).click()
  await expect(page.getByRole('button', { name: 'OK', exact: true })).toBeDisabled()
  await page.reload()
  await inputMode(page, 'Summe')
  await enter(page, 180)
  await enter(page, 0)
  await enter(page, 100)
  await confirmDetails(page)
  await enter(page, 0)
  await expect(score(page, 0)).toHaveText('21')
  await enter(page, 20)
  await confirmDetails(page)
  await expect(score(page, 0)).toHaveText('21')
})

test('detailed scoring ends the visit after three darts and offers a checkout', async ({ page }) => {
  await signIn(page)
  // Single darts are the default.
  await startMatch(page, '301', 1, null)
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Triple' }).click()
    await page.getByRole('button', { name: 'T20', exact: true }).click()
  }
  await expect(score(page, 0)).toHaveText('121')
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Miss', exact: true }).click()
  await expect(page.locator('.checkout-route')).toBeVisible()
  await page.getByRole('button', { name: 'Triple' }).click()
  await page.getByRole('button', { name: 'T20', exact: true }).click()
  await expect(score(page, 0)).toHaveText('61')
})

test('a correction waits for the visit being entered', async ({ page }) => {
  await signIn(page)
  await startMatch(page, '301', 1, null)
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Miss', exact: true }).click()
  await page.getByRole('button', { name: '20', exact: true }).click()
  const history = page.getByRole('button', { name: 'Verlauf', exact: true })
  if (await history.isVisible()) await history.click()
  await page.getByRole('button', { name: /Ada.*0/ }).last().click()
  await expect(page.getByText('Erst die Aufnahme abschließen oder zurücknehmen.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Korrektur|Speichern/ })).toHaveCount(0)
  await expect(score(page, 0)).toHaveText('281')
})

test('statistics of one match: live, afterwards, in the history and on the statistics screen', async ({ page }) => {
  await signIn(page)
  const url = await startMatch(page, '301', 1, null)
  const dart = async (label: string, modifier?: string) => {
    if (modifier) await page.getByRole('button', { name: modifier, exact: true }).click()
    await page.getByRole('button', { name: label, exact: true }).click()
  }
  const misses = async () => {
    for (let i = 0; i < 3; i++) await dart('Miss')
  }
  const view = page.getByTestId('match-stats')
  for (let i = 0; i < 3; i++) await dart('T20', 'Triple')

  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('button', { name: 'Match-Statistik' }).click()
  await expect(view.getByText('3 erfasste Darts')).toBeVisible()
  await expect(view.getByText('180,00').first()).toBeVisible()
  await expectNoSidewaysScroll(page)
  await page.keyboard.press('Escape')
  await expect(view).toBeHidden()

  await misses()
  await dart('T20', 'Triple')
  await dart('1')
  await dart('D20', 'Double')
  await misses()
  await dart('D10', 'Double')

  const finished = async () => {
    await expect(view.getByText('7 erfasste Darts')).toBeVisible()
    await expect(view.getByText('1 Treffer aus 1 Versuchen')).toBeVisible()
    await expect(view.getByText('1/1 (100')).toBeVisible()
    await view.getByRole('group', { name: 'Spieler' }).getByRole('button', { name: 'Cleo' }).click()
    await expect(view.getByText('6 erfasste Darts')).toBeVisible()
    await expectNoSidewaysScroll(page)
  }
  await finished()
  const id = url.split('/').pop()!
  await expect
    .poll(async () => ((await (await page.request.get(`/api/v1/matches/${id}`)).json()) as { status: string }).status)
    .toBe('finished')
  await page.goto(`/history?match=${id}`)
  await finished()
  await page.goto('/stats')
  await page.getByRole('button', { name: 'Match', exact: true }).click()
  await page.getByRole('combobox', { name: 'Match' }).selectOption(id)
  await finished()

  // A deleted match also disappears from this device.
  await page.goto(`/history?match=${id}`)
  // The copy on this device shows first. A click while the list still arrives can miss the button.
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Match löschen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.goto('/stats')
  await page.getByRole('button', { name: 'Match', exact: true }).click()
  await expect(page.locator(`option[value="${id}"]`)).toHaveCount(0)
})

test('the ranking leads to the statistics behind a place', async ({ page }) => {
  await signIn(page)
  await page.goto('/stats')
  await page.getByRole('button', { name: 'Rangliste' }).click()
  await choosePeriod(page, 'Gesamt')
  const list = page.getByRole('list', { name: 'Rangliste' })
  await expect(list.getByRole('button').first()).toContainText('1.')
  await expect(list).toContainText('Ada (Du)')
  await expectNoSidewaysScroll(page)
  await page.getByLabel('Rangfolge nach').selectOption('winRate')
  await expect(page.getByText('Einen Platz gibt es ab 3 Matches.')).toBeVisible()
  await expect(page.getByText('Training mitzählen')).toBeHidden()
  await page.getByLabel('Rangfolge nach').selectOption('average')
  const row = list.getByRole('button', { name: /Ben/ })
  const average = await row.locator('.fig').last().textContent()
  await row.click()
  await expect(page.locator('.lead-value')).toHaveText(average!)
})

test('cricket marks', async ({ page }) => {
  await signIn(page)
  await page.goto('/play')
  await page.getByRole('button', { name: 'Cricket', exact: true }).click()
  await page.locator('.player-pool').getByRole('button', { name: /^Cleo/ }).click()
  await page.getByRole('button', { name: 'Match starten' }).click()
  await page.getByRole('button', { name: 'T20', exact: true }).click()
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Miss', exact: true }).click()
  await expect(page.locator('.cricket-table').getByLabel('3', { exact: true })).toHaveCount(1)
  await expectNoSidewaysScroll(page)
})

test('scoring continues offline and is uploaded later', async ({ page, context }) => {
  await signIn(page)
  const url = await startMatch(page)
  await enter(page, 100)
  const id = url.split('/').pop()!
  // The match itself is uploaded in the background too, so the server may not know it yet.
  const stored = async () => {
    const response = await page.request.get(`/api/v1/matches/${id}`)
    if (response.status() === 404) return 0
    return ((await response.json()) as { events: unknown[] }).events.length
  }
  await expect.poll(stored).toBe(1)

  await context.setOffline(true)
  await enter(page, 60)
  await enter(page, 85)
  await expect(score(page, 0)).toHaveText('116')
  await expect(page.getByText('Offline').first()).toBeVisible()

  await context.setOffline(false)
  await expect.poll(stored, { timeout: 30_000 }).toBe(3)
  await page.reload()
  await expect(score(page, 0)).toHaveText('116')
  await expect(score(page, 1)).toHaveText('241')
})

test('another device follows live and takes over the scoring', async ({ page, browser, baseURL }) => {
  await signIn(page)
  const url = await startMatch(page)
  await enter(page, 100)

  const other = await browser.newContext({ baseURL, locale: 'de-DE' })
  const second = await other.newPage()
  await signIn(second)
  await second.goto(url)
  await expect(score(second, 0)).toHaveText('201')
  await second.getByRole('button', { name: 'Eingabe übernehmen' }).click()
  await inputMode(second, 'Summe')
  await enter(second, 45)
  await expect(score(second, 1)).toHaveText('256')

  await expect(page.getByText('Live-Ansicht')).toBeVisible({ timeout: 20_000 })
  await expect(score(page, 1)).toHaveText('256')
  await other.close()
})

test('a member without admin rights can name a scorekeeper', async ({ page }) => {
  await signIn(page, 'ben')
  await startMatch(page)
  await enter(page, 26)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('button', { name: 'Scorekeeper' }).click()
  await page.getByRole('dialog').getByText('Ada', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText('Scorekeeper aktualisiert')).toBeVisible()
})

test('the app opens without a connection and starts a match', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright emulates offline service workers in Chromium only')
  await signIn(page)
  await page.goto('/play')
  await expect(page.locator('.player-pool').getByRole('button', { name: /^Cleo/ })).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await context.setOffline(true)
  await page.reload()
  await startMatch(page)
  await untilStored(page, () => enter(page, 180))
  await page.reload()
  await expect(score(page, 0)).toHaveText('121')

  await context.setOffline(false)
  const id = page.url().split('/').pop()!
  await expect
    .poll(async () => (await page.request.get(`/api/v1/matches/${id}`)).status(), { timeout: 40_000 })
    .toBe(200)
})

test('scores and keys are both visible on a phone in landscape', async ({ page }) => {
  await signIn(page)
  await startMatch(page)
  await page.setViewportSize({ width: 734, height: 343 })
  await expect(page.getByRole('button', { name: /umschalten$/ })).toBeVisible()
  for (const mode of ['Summe', 'Einzeldarts'] as const) {
    await inputMode(page, mode)
    await expect(score(page, 0)).toBeInViewport({ ratio: 1 })
    await expect(score(page, 1)).toBeInViewport({ ratio: 1 })
    const keys = page.locator('.score-input button:visible')
    for (const key of await keys.all()) {
      await expect(key).toBeInViewport({ ratio: 1 })
      expect((await key.boundingBox())!.height).toBeGreaterThanOrEqual(43.5)
    }
    await expectNoSidewaysScroll(page)
  }
  await page.getByRole('button', { name: 'Miss' }).click()
  await expect(page.getByRole('button', { name: /^Dart entfernen/ })).toHaveCount(1)
})

test('the key to the board and the one back are the same, and taking back is undone with one touch', async ({ page }) => {
  await signIn(page)
  await startMatch(page, '301', 1, null)
  await inputMode(page, 'Einzeldarts')
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await press('T20 direkt eingeben')
  await press('T20 direkt eingeben')
  await press('20')
  await expect(score(page, 0)).toHaveText('161')

  const toBoard = page.getByRole('button', { name: 'Board', exact: true })
  const there = (await toBoard.boundingBox())!
  await toBoard.click()
  const back = (await page.getByRole('button', { name: 'Tasten', exact: true }).boundingBox())!
  const undo = (await page.getByRole('button', { name: 'Rückgängig' }).boundingBox())!
  const [x, y] = [there.x + there.width / 2, there.y + there.height / 2]
  const holds = (box: typeof back) => x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height
  expect(holds(back)).toBe(true)
  expect(holds(undo)).toBe(false)
  // Touching the same place once more leads back and changes no score.
  await page.mouse.click(x, y)
  await expect(toBoard).toBeVisible()
  await expect(score(page, 0)).toHaveText('161')

  // Taken back by mistake: what was thrown is offered again until something else is entered.
  await press('Rückgängig')
  await expect(score(page, 0)).toHaveText('301')
  await press('T20 T20 20 wieder eintragen')
  await expect(score(page, 0)).toHaveText('161')
  await press('Rückgängig')
  await press('5')
  await expect(page.getByRole('button', { name: /wieder eintragen/ })).toBeHidden()

  // The board stays for the next visit.
  await press('Board')
  await press('Miss')
  await press('Miss')
  await expect(score(page, 0)).toHaveText('296')
  await expect(page.getByRole('button', { name: 'Tasten', exact: true })).toBeVisible()
})

test('the key back lies exactly on the key to the board, in every game and both ways round', async ({ page }) => {
  await signIn(page)
  const { width, height } = page.viewportSize()!
  for (const game of ['301', 'Cricket', 'Shanghai', 'Killer']) {
    await page.goto('/play')
    await page.getByRole('button', { name: game, exact: true }).click()
    const start = page.getByRole('button', { name: 'Match starten' })
    // From the second game on the players are still chosen.
    if (game === '301') await page.locator('.player-pool').getByRole('button', { name: /^Cleo/ }).click()
    await start.click()
    await expect(page).toHaveURL(/\/match\//)
    if (game === '301') await inputMode(page, 'Einzeldarts')
    for (const size of [{ width, height }, { width: height, height: width }]) {
      await page.setViewportSize(size)
      const place = async (name: string) => {
        // After turning the device the layout takes a moment to come to rest.
        for (let last = ''; ; await page.waitForTimeout(100)) {
          const { x, y, width: w, height: h } = (await page.getByRole('button', { name, exact: true }).boundingBox())!
          const edges = [x, y, x + w, y + h]
          if (edges.join() === last) return edges
          last = edges.join()
        }
      }
      const there = await place('Board')
      await page.getByRole('button', { name: 'Board', exact: true }).click()
      const back = await place('Tasten')
      there.forEach((edge, i) => expect(Math.abs(edge - back[i])).toBeLessThan(3))
      await page.getByRole('button', { name: 'Tasten', exact: true }).click()
    }
    // Turning the device while the board is open leaves a key large enough to touch.
    await page.getByRole('button', { name: 'Board', exact: true }).click()
    await page.setViewportSize({ width, height })
    const key = page.getByRole('button', { name: 'Tasten', exact: true })
    await expect(key).toBeInViewport({ ratio: 1 })
    expect((await key.boundingBox())!.height).toBeGreaterThanOrEqual(41)
  }
})

test('every game comes with its guide, before and during the match', async ({ page }) => {
  await signIn(page)
  await page.goto('/play')
  for (const game of ['Killer', 'Cricket', '301']) {
    await page.getByRole('button', { name: game, exact: true }).click()
    await page.getByRole('button', { name: /^Spielanleitung/ }).click()
    const guide = page.getByRole('dialog', { name: game })
    await expect(guide.getByRole('listitem').first()).toBeVisible()
    await expect(guide.getByText('Best of', { exact: true })).toBeVisible()
    // The arrow keys scroll it: there is nothing else to go to.
    await expect(guide.getByRole('article')).toBeFocused()
    await expectNoSidewaysScroll(page)
    await page.keyboard.press('Escape')
  }
  await startMatch(page)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('button', { name: 'Spielanleitung' }).click()
  await expect(page.getByRole('dialog', { name: 'X01' }).getByText('Double Out', { exact: true })).toBeVisible()
})

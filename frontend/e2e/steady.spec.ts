import { expect, test, type Page } from '@playwright/test'
import { inputMode, signIn } from './helpers'

/** Where the parts of the match lie, rounded to half a pixel. */
const places = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      ['.stage-board', '.board', '.panel-score', '.cricket-table', '.stage-more']
        .map((part) => [part, document.querySelector(part)?.getBoundingClientRect()] as const)
        .filter(([, box]) => box)
        .map(([part, box]) => [part, [box!.x, box!.y, box!.width, box!.height].map((n) => Math.round(n * 2) / 2)]),
    ),
  )

test('nothing moves above the input when it changes between keys, board and sum', async ({ page }) => {
  await signIn(page)
  for (const game of ['301', 'Cricket', 'Shanghai', 'Killer']) {
    await page.goto('/play')
    await page.getByRole('button', { name: game, exact: true }).click()
    // From the second game on the players are still chosen.
    if (game === '301') await page.locator('.player-pool').getByRole('button', { name: /^Cleo/ }).click()
    await page.getByRole('button', { name: 'Match starten' }).click()
    await expect(page).toHaveURL(/\/match\//)
    if (game === '301') await inputMode(page, 'Einzeldarts')
    await page.evaluate(() => document.fonts.ready)
    const before = await places(page)
    expect(Object.keys(before)).toContain('.stage-board')
    await page.getByRole('button', { name: 'Board', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Tasten', exact: true })).toBeVisible()
    expect(await places(page), `${game}, board`).toEqual(before)
    await page.getByRole('button', { name: 'Tasten', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Board', exact: true })).toBeVisible()
    expect(await places(page), `${game}, keys`).toEqual(before)
    if (game === '301') {
      await inputMode(page, 'Summe')
      expect(await places(page), `${game}, sum`).toEqual(before)
      await inputMode(page, 'Einzeldarts')
    }
  }
})

test('the title is at the same height on every page', async ({ page }) => {
  await signIn(page)
  const heights: Record<string, number> = {}
  for (const path of ['/', '/training', '/history', '/stats', '/tournaments', '/players', '/profile', '/play']) {
    await page.goto(path)
    const title = page.getByRole('heading', { level: 1 })
    await expect(title).toBeVisible()
    await page.waitForLoadState('networkidle')
    heights[path] = Math.round((await title.boundingBox())!.y * 2) / 2
  }
  // One with a line below its title.
  await page.goto('/tournaments/new')
  await page.getByLabel('Name', { exact: true }).fill('Wasserwaage')
  for (const name of ['Cleo', 'Dimitri']) await page.locator('.player-pool').getByRole('button', { name: new RegExp(`^${name}`) }).click()
  await page.getByRole('button', { name: 'Turnier anlegen' }).click()
  await expect(page.getByRole('heading', { name: 'Wasserwaage' })).toBeVisible()
  await expect(page.locator('.page-sub')).toBeVisible()
  await page.waitForLoadState('networkidle')
  heights.tournament = Math.round((await page.getByRole('heading', { level: 1 }).boundingBox())!.y * 2) / 2
  expect(new Set(Object.values(heights)), JSON.stringify(heights)).toHaveProperty('size', 1)
})

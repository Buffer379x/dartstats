import { expect, test, type Browser, type Page } from '@playwright/test'
import { choosePlayers, enter, expectNoSidewaysScroll, score, signIn, startMatch } from './helpers'

const code = (page: Page) => page.getByTestId('code').textContent().then((text) => text!.replace(' ', ''))

/** Another device, without the sign-in of the first. */
async function device(browser: Browser, baseURL: string, viewport?: { width: number; height: number }): Promise<Page> {
  return (await browser.newContext({ baseURL, locale: 'de-DE', ...(viewport ? { viewport } : {}) })).newPage()
}

test('a television shows the score without an account until it is stopped', async ({ page, browser, baseURL }) => {
  await signIn(page)
  await startMatch(page)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('button', { name: 'Auf dem Fernseher zeigen' }).click()
  const start = page.getByRole('button', { name: 'Anzeige starten' })
  const stop = page.getByRole('button', { name: 'Anzeige beenden' })
  // A run that broke off may have left one open.
  await expect(start.or(stop)).toBeVisible()
  if (await stop.isVisible()) await stop.click()
  await start.click()
  const shared = await code(page)
  await expectNoSidewaysScroll(page)
  await page.keyboard.press('Escape')

  const tv = await device(browser, baseURL!, { width: 1920, height: 1080 })
  await tv.goto('/')
  await tv.getByRole('link', { name: 'Spielstand mit Code ansehen' }).click()
  await tv.getByLabel('Code').fill(shared)
  await tv.getByRole('button', { name: 'Spielstand zeigen' }).click()
  await expect(score(tv, 0)).toHaveText('301')
  await enter(page, 60)
  await expect(score(tv, 0)).toHaveText('241')
  await expectNoSidewaysScroll(tv)

  // The next match comes by itself.
  await choosePlayers(page, 'Ada', 'Cleo')
  await page.getByRole('button', { name: '501', exact: true }).click()
  await page.getByRole('button', { name: 'Match starten' }).click()
  await expect(score(tv, 0)).toHaveText('501')

  // Looking at it from another match changes nothing until asked to.
  await choosePlayers(page, 'Ada', 'Cleo')
  await page.getByRole('button', { name: '301', exact: true }).click()
  const shares: string[] = []
  page.on('request', (r) => { if (r.url().endsWith('/me/board')) shares.push(r.method()) })
  await page.getByRole('button', { name: 'Match starten' }).click()
  await expect(score(tv, 0)).toHaveText('301')
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('button', { name: 'Auf dem Fernseher zeigen' }).click()
  expect(await code(page)).toBe(shared)
  await page.keyboard.press('Escape')
  expect(shares).not.toContain('POST')

  // It can be stopped without any match.
  await page.goto('/')
  await page.getByRole('button', { name: 'Öffnen' }).click()
  expect(await code(page)).toBe(shared)
  await expectNoSidewaysScroll(page)
  await stop.click()
  await expect(page.getByText('Deine Anzeige für den Fernseher')).toBeHidden()
  await expect(tv.getByText('Diese Anzeige wurde beendet oder der Code stimmt nicht.')).toBeVisible()
  await tv.context().close()
})

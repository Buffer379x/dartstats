import { expect, test, type Page, type TestInfo } from '@playwright/test'

export const PASSWORD = 'dartstats-demo'

/** When a test began to use the app. */
const begun = new WeakMap<TestInfo, number>()

/**
 * All tests share one database. What the one before has played last must not be offered in this one, so the
 * server only tells of matches since the beginning of the test.
 */
async function forgetEarlierMatches(page: Page): Promise<void> {
  const info = test.info()
  if (!begun.has(info)) begun.set(info, Date.now())
  // Not with route(), which sees nothing in WebKit once the service worker is there.
  await page.addInitScript((since) => {
    const ask = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const response = await ask(input, init)
      if (!String(input).endsWith('/me/last-match') || response.status !== 200) return response
      const { startedAt } = (await response.clone().json()) as { startedAt: string }
      return Date.parse(startedAt) < since ? new Response(null, { status: 204 }) : response
    }
  }, begun.get(info)!)
}

export async function signIn(page: Page, username = 'ada'): Promise<void> {
  await forgetEarlierMatches(page)
  await page.goto('/')
  await page.getByLabel('Benutzername').fill(username)
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page.getByRole('navigation')).toBeVisible()
}

/** One of the usual stretches of time. */
export async function choosePeriod(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: /^Zeitraum: / }).click()
  await page.getByRole('dialog', { name: 'Zeitraum' }).getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('button', { name: `Zeitraum: ${name}` })).toBeVisible()
}

/** A phone has one button that switches to the other mode, larger screens show both. */
export async function inputMode(page: Page, mode: 'Summe' | 'Einzeldarts'): Promise<void> {
  const button = page.getByRole('button', { name: new RegExp(`^(${mode}|Auf ${mode} umschalten)$`) })
  const other = page.getByRole('button', { name: /^Auf (Summe|Einzeldarts) umschalten$/ })
  await expect(button.or(other)).toBeVisible()
  if (await button.isVisible()) await button.click()
}

/** A new match begins empty. In the order in which they throw. */
export async function choosePlayers(page: Page, ...names: string[]): Promise<void> {
  await page.goto('/play')
  for (const name of names) await page.locator('.player-pool').getByRole('button', { name: new RegExp(`^${name}`) }).click()
}

/** Straight in, double out, against the guest Cleo, entered as sums. Returns the match address. */
export async function startMatch(page: Page, start = '301', legs = 1, mode: 'Summe' | null = 'Summe'): Promise<string> {
  await choosePlayers(page, 'Ada', 'Cleo')
  await page.getByRole('button', { name: start, exact: true }).click()
  for (let i = 3; i > legs; i--) await page.getByRole('button', { name: 'Legs -' }).click()
  await page.getByRole('button', { name: 'Match starten' }).click()
  await expect(page).toHaveURL(/\/match\//)
  await expect(score(page, 0)).toHaveText(start)
  if (mode) await inputMode(page, mode)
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

/** Input shows at once and is encrypted and stored right after. Wait for that before closing or reloading the page. */
export async function untilStored(page: Page, action: () => Promise<void>): Promise<void> {
  // Every write uses a new iv, so a changed iv means a finished write.
  const writes = () => page.evaluate(() => new Promise<string>((resolve, reject) => {
    const request = indexedDB.open('dartstats')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const all = db.transaction('records').objectStore('records').getAll()
      all.onerror = () => reject(all.error)
      all.onsuccess = () => {
        db.close()
        resolve(all.result.filter((r) => r.kind === 'match').map((r) => `${r.id}:${r.sealed.iv.join()}`).join('|'))
      }
    }
  }))
  const before = await writes()
  await action()
  await expect.poll(writes).not.toBe(before)
}

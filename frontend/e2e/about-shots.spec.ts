import { writeFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { PASSWORD } from './helpers'

/**
 * Takes the pictures of the page /about from the app itself, in both languages and both themes. Only on demand:
 * ABOUT_SHOTS=1 npx playwright test about-shots --project=desktop-chromium
 * with a fresh demo database. Look at the pictures before committing them.
 */
test.skip(!process.env.ABOUT_SHOTS, 'only takes pictures')
test.setTimeout(600_000)

const DIR = 'src/screens/about/shots'
/** ABOUT_SHOTS=home,tv takes only these. */
const only = process.env.ABOUT_SHOTS === '1' ? [] : (process.env.ABOUT_SHOTS ?? '').split(',')
type Visits = ([string, number] | string[])[]

async function call<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  return page.evaluate(async ([method, path, body]) => {
    const token = decodeURIComponent(/XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '')
    const answer = await fetch(`/api/v1${path as string}`, {
      method: method as string, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
    })
    if (!answer.ok) throw new Error(`${method as string} ${path as string}: ${answer.status} ${await answer.text()}`)
    return answer.status === 204 ? null : await answer.json()
  }, [method, path, body]) as Promise<T>
}

test('pictures for /about', async ({ browser, baseURL }) => {
  /** A device of somebody who is signed in. What was made up for the pictures is not announced in them. */
  const device = async (who: string, viewport: { width: number; height: number }, scale: number, language: string, theme: string, touch = false) => {
    const context = await browser.newContext({ baseURL: baseURL!, viewport, deviceScaleFactor: scale, serviceWorkers: 'block', reducedMotion: 'reduce', hasTouch: touch, locale: language })
    const page = await context.newPage()
    const hide = (user: Record<string, unknown> | null) => (user ? { ...user, demo: false } : user)
    await page.route('**/api/v1/session', async (route) => {
      const answer = await route.fetch()
      const json = (await answer.json().catch(() => null)) as { user: Record<string, unknown> } | null
      await route.fulfill({ response: answer, ...(json?.user ? { json: { ...json, user: hide(json.user) } } : {}) })
    })
    await page.goto('/')
    await page.locator('input[autocomplete="username"]').fill(who)
    await page.locator('input[type="password"]').fill(PASSWORD)
    await page.locator('button[type="submit"]').click()
    await expect(page.getByRole('navigation')).toBeVisible()
    await call(page, 'PATCH', '/me', { settings: { locale: language, theme } })
    await page.reload()
    await expect(page.locator(`html[lang="${language}"][data-theme="${theme}"]`)).toBeAttached()
    return page
  }

  const save = async (page: Page, name: string, part?: Locator, wait = 900) => {
    if (only.length > 0 && !only.includes(name.split('.')[0])) return
    await page.waitForTimeout(wait)
    await page.mouse.move(0, 0)
    const png = await (part ?? page).screenshot({ animations: 'disabled' })
    // The browser can write the small format itself.
    const { webp, size } = await page.evaluate(async (data) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      canvas.getContext('2d')!.drawImage(image, 0, 0)
      return { webp: canvas.toDataURL('image/webp', 0.82).split(',')[1], size: `${image.width} x ${image.height}` }
    }, png.toString('base64'))
    console.log(name, size)
    writeFileSync(`${DIR}/${name}.webp`, Buffer.from(webp, 'base64'))
  }

  const begin = async (page: Page, playerIds: string[], visits: Visits, more: Record<string, unknown> = {}) => {
    const id = crypto.randomUUID()
    const device = await page.evaluate(() => {
      const known = localStorage.getItem('dartstats.device') ?? crypto.randomUUID()
      localStorage.setItem('dartstats.device', known)
      return known
    })
    const sides = playerIds.map((playerId) => ({ name: null, members: [{ id: crypto.randomUUID(), playerId }] }))
    const at = new Date(Date.now() - 600_000).toISOString()
    await call(page, 'POST', '/matches', {
      id, context: 'match', sides, startedAt: at, deviceId: device,
      config: { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 3, sets: 1 } }, ...more,
    })
    const { leaseEpoch } = await call<{ leaseEpoch: number }>(page, 'GET', `/matches/${id}`)
    await call(page, 'POST', `/matches/${id}/events`, {
      deviceId: device, leaseEpoch, baseVersion: 0,
      events: visits.map((visit, i) => ({
        id: crypto.randomUUID(), createdAt: at, type: 'visit',
        payload: { participant: sides[i % sides.length].members[0].id, ...(typeof visit[1] === 'number' ? { kind: visit[0], total: visit[1] } : { kind: 'darts', darts: visit }) },
      })),
    })
    return id
  }
  const totals = (...numbers: number[]): Visits => numbers.map((n) => ['total', n])

  const tablet = { width: 1194, height: 834 }
  const phone = { width: 393, height: 852 }

  for (const language of ['de', 'en']) {
    for (const theme of ['dark', 'light']) {
      const as = (name: string) => `${name}.${language}.${theme}`
      const ada = await device('ada', tablet, 1.5, language, theme, true)
      const own = await device('ada', phone, 2, language, theme, true)
      const friend = await device('ben', phone, 2, language, theme, true)
      const both: [Page, string][] = [[ada, ''], [own, '-phone']]
      const players = await call<{ id: string; name: string }[]>(ada, 'GET', '/players')
      const idOf = (name: string) => players.find((p) => p.name === name)!.id
      const made: string[] = []
      const shortcut = (page: Page) => page.locator('.keys-shortcuts button')

      for (const [page, kind] of both) {
        // At the board, with the way out on the scoreboard.
        const match = await begin(page, [idOf('Ada'), idOf('Ben')], totals(100, 60, 140, 85, 60, 121, 60, 45))
        made.push(match)
        await page.goto(`/match/${match}`)
        await shortcut(page).first().click()
        await save(page, as(`match${kind}`))

        // Alone against the computer, while it throws.
        const bot = await begin(page, [idOf('Ada'), 'b0700000-0000-4000-8000-000000000007'], totals(100, 85, 60), { context: 'training' })
        made.push(bot)
        await page.goto(`/match/${bot}`)
        await expect(page.locator('.dartboard-dart')).toHaveCount(2, { timeout: 30_000 })
        await save(page, as(`bot${kind}`), undefined, 0)
      }

      // On the television.
      const board = await call<{ code: string }>(ada, 'POST', '/me/board', { matchId: made[0] })
      const tv = await (await browser.newContext({ baseURL: baseURL!, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, serviceWorkers: 'block', locale: language, colorScheme: theme as 'dark' })).newPage()
      await tv.goto(`/tv#${board.code}`)
      await expect(tv.getByTestId('score-0')).toBeVisible()
      await save(tv, as('tv'))
      await call(ada, 'DELETE', '/me/board')
      await tv.context().close()

      // On drawn devices. The camera of the phone and the edge below are left free by the app itself.
      const small = await device('ada', phone, 2, language, theme, true)
      await small.addInitScript(() => addEventListener('DOMContentLoaded', () => {
        document.head.append(Object.assign(document.createElement('style'), { textContent: ':root:root { --safe-top: 50px; --safe-bottom: 20px }' }))
      }))
      // On the phone in front of the television, with the darts that are not shown there yet.
      const entered = await begin(small, [idOf('Ada'), idOf('Ben')], totals(100, 60, 140, 85, 60, 121, 60, 45))
      await small.goto(`/match/${entered}`)
      await shortcut(small).first().click()
      await save(small, as('entry-phone'))
      await call(small, 'DELETE', `/matches/${entered}`)
      await small.goto('/play')
      await expect(small.locator('.player-pool')).toBeAttached()
      await save(small, as('play-phone'))
      await small.context().close()

      const cricket = await begin(ada, [idOf('Ada'), idOf('Ben')], [
        ['T20', 'S20', 'S19'], ['T19', 'S18', 'M'], ['T18', 'S19', 'M'], ['S20', 'T17', 'M'], ['T17', 'S16', 'M'], ['S20', 'S20', 'S16'], ['S18', 'T16', 'SB'], ['S18', 'S18', 'DB'],
      ], { config: { mode: 'cricket', variant: 'standard', format: { type: 'first_to', legs: 3, sets: 1 } } })
      await ada.goto(`/match/${cricket}`)
      await expect(ada.getByTestId('score-0')).toBeVisible()
      await save(ada, as('cricket'))
      await call(ada, 'DELETE', `/matches/${cricket}`)

      const upright = await device('ada', { width: 834, height: 1194 }, 1.25, language, theme, true)
      const over = await begin(upright, [idOf('Ada'), idOf('Ben')], [
        ['T20', 'T20', 'S20'], ['T20', 'S20', 'S20'], ['T20', 'S20', 'S20'], ['S20', 'S20', 'S5'], ['S20', 'S20', 'S20'], ['T19', 'S20', 'S4'],
        ['T20', 'S20', 'S5'], ['T20', 'T20', 'S20'], ['T20', 'S16', 'D20'],
      ], { config: { mode: 'x01', start: 501, in: 'straight', out: 'double', format: { type: 'first_to', legs: 1, sets: 1 } } })
      await upright.goto(`/match/${over}`)
      await expect(upright.locator('.summary')).toBeVisible()
      await save(upright, as('result'))
      await call(upright, 'DELETE', `/matches/${over}`)
      await upright.context().close()

      // Two places, one match, at the same moment.
      const remote = await begin(own, [idOf('Ada'), idOf('Ben')], totals(140, 100), { remote: true })
      made.push(remote)
      await friend.goto(`/match/${remote}`)
      await own.goto(`/match/${remote}`)
      await expect(shortcut(own).first()).toBeVisible()
      await expect(friend.getByTestId('score-0')).toHaveText('361')
      const talk: [Page, string][] = language === 'de'
        ? [[friend, 'Hi Ada, Board hängt 👋'], [own, 'Hier auch. Gut Dart!'], [friend, 'Stark, gleich mit 140 anfangen']]
        : [[friend, 'Hi Ada, board is up 👋'], [own, 'Here too. Good darts!'], [friend, 'Starting with a 140, nice']]
      for (const [who, text] of talk) await call(who, 'POST', `/matches/${remote}/messages`, { id: crypto.randomUUID(), text })
      await friend.getByRole('button', { name: /^Chat/ }).click()
      await expect(friend.getByRole('log').getByText(talk[2][1])).toBeVisible({ timeout: 15_000 })
      await expect(own.getByRole('button', { name: /^Chat, / })).toBeVisible({ timeout: 15_000 })
      await shortcut(own).nth(0).click()
      await shortcut(own).nth(0).click()
      await save(own, as('remote-ada'))
      await save(friend, as('remote-ben'))

      // A knockout that is over.
      await call(ada, 'POST', '/me/confirm-password', { password: PASSWORD })
      await call(ada, 'POST', '/admin/test-data', { part: 'knockout', name: language === 'de' ? 'Winterpokal' : 'Winter Cup' })
      const [cup] = await call<{ id: string }[]>(ada, 'GET', '/tournaments')
      for (const [page, kind] of both) {
        await page.goto(`/tournaments/${cup.id}`)
        // On a phone one round at a time is shown, and the first one has the most to see.
        if (kind) await page.locator('.segmented-btn').first().click()
        await page.addStyleTag({ content: ':has(> .menu-row-danger) { display: none }' })
        await save(page, as(`cup${kind}`))
      }
      await call(ada, 'DELETE', '/admin/test-data')
      for (const id of made) await call(ada, 'DELETE', `/matches/${id}`)

      // The screen of the laptop without the bar of the browser.
      const laptop = await device('ada', { width: 1440, height: 820 }, 1.25, language, theme)
      await laptop.goto('/')
      await save(laptop, as('home'))
      await laptop.context().close()

      const desk = await device('ada', { width: 1440, height: 900 }, 1.25, language, theme)
      for (const [page, kind] of [[desk, ''], [own, '-phone']] as const) {
        await page.goto('/stats')
        await save(page, as(`stats${kind}`))
        await page.addStyleTag({ content: '.tabbar { display: none }' })
        await save(page, as(`hits${kind}`), page.locator('.section').filter({ has: page.locator('.dartboard-heat') }))
      }
      // As the demo was before.
      for (const page of [ada, friend]) await call(page, 'PATCH', '/me', { settings: { locale: 'de', theme: 'system' } })
      for (const page of [ada, own, friend, desk]) await page.context().close()
    }
  }
})

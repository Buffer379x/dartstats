import { expect, test } from '@playwright/test'
import { choosePlayers, expectNoSidewaysScroll, PASSWORD, signIn } from './helpers'

test('wrong password is refused', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Benutzername').fill('ada')
  await page.getByLabel('Passwort').fill('not-the-password')
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
})

test('every screen loads without errors, foreign requests or sideways scrolling', async ({ page, baseURL }) => {
  const problems: string[] = []
  page.on('console', (m) => {
    // Before sign-in the session check answers normally, so any error here is ours.
    if (m.type() === 'error') problems.push(m.text())
  })
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) problems.push(`foreign request ${r.url()}`)
  })
  await signIn(page)
  for (const path of ['/', '/play', '/training', '/stats', '/history', '/players', '/profile', '/admin']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expectNoSidewaysScroll(page)
  }
  expect(problems).toEqual([])
})

test('the preview server uses the production content security policy', async ({ page, request }) => {
  const shell = await page.goto('/')
  const api = await request.get('/api/v1/health')
  expect(shell!.headers()['content-security-policy']).toBe(api.headers()['content-security-policy'])
})

test('the icons are there for the browser and the home screen', async ({ page, request }) => {
  await page.goto('/')
  const linked = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').evaluateAll((all) => all.map((l) => l.getAttribute('href')!))
  const manifest = await (await request.get((await page.locator('link[rel="manifest"]').getAttribute('href'))!)).json()
  const icons = [...linked, ...manifest.icons.map((icon: { src: string }) => icon.src)]
  expect(icons).toContain('/apple-touch-icon.png')
  expect(icons).toHaveLength(6)
  for (const url of icons) {
    // Apache's default configuration answers /icons/ from its own folder.
    expect(url).not.toMatch(/^\/icons\//)
    const answer = await request.get(url)
    expect(answer.headers()['content-type'], url).toMatch(/^image\//)
    expect((await answer.body()).length, url).toBeGreaterThan(500)
  }
})

test('theme and language are applied and kept', async ({ page }) => {
  await signIn(page, 'ben')
  await page.goto('/profile')
  const html = page.locator('html')
  const stored = page.waitForResponse((r) => r.request().method() === 'PATCH')
  await page.getByRole('button', { name: 'Hell', exact: true }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await stored
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Dunkel', exact: true }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: /Englisch|English/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Settings|Profile/)
  // The other tests need the account in German again, so wait until that is saved.
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.request().postDataJSON().settings?.locale === 'de')
  await page.getByRole('button', { name: /German|Deutsch/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Einstellungen|Profil/)
  await saved
})

test('an invitation creates an account that is signed in', async ({ page, browser, baseURL }) => {
  await signIn(page)
  await page.goto('/admin')
  await page.getByRole('button', { name: 'Einladungen' }).click()
  await page.getByRole('button', { name: /Einladung erstellen|Link erstellen/ }).click()
  const confirm = page.locator('#confirm-password-input')
  const link = page.locator('input[value*="/join#"], code:has-text("/join#")').first()
  await expect(confirm.or(link)).toBeVisible()
  if (await confirm.isVisible()) {
    await confirm.fill(PASSWORD)
    await page.getByRole('button', { name: 'Bestätigen' }).click()
  }
  await expect(link).toBeVisible()
  const url = (await link.getAttribute('value')) ?? (await link.innerText())

  const guest = await browser.newContext({ baseURL, locale: 'de-DE' })
  const join = await guest.newPage()
  await join.goto(`/join${new URL(url).hash}`)
  const username = `neu-${Date.now().toString(36)}`
  await join.locator('#reg-username').fill(username)
  await join.locator('#reg-name').fill(username)
  await join.locator('#reg-password').fill('a-long-password')
  await join.locator('#reg-confirm').fill('a-long-password')
  await join.getByRole('button', { name: /Konto (erstellen|anlegen)/ }).click()
  await expect(join.getByRole('navigation')).toBeVisible()

  // The link works once.
  await page.goto(`/join${new URL(url).hash}`)
  await expect(page.getByRole('link', { name: /Anmeld/ })).toBeVisible()
  await guest.close()
})

test('signing out removes the data on this device', async ({ page }) => {
  await signIn(page)
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Abmelden' }).click()
  await expect(page.getByLabel('Benutzername')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Benutzername')).toBeVisible()
})

test('signing out in one tab closes the account in the others', async ({ page, context }) => {
  await signIn(page)
  const second = await context.newPage()
  await second.goto('/')
  await expect(second.getByRole('navigation')).toBeVisible()
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Abmelden' }).click()
  await expect(second.getByLabel('Benutzername')).toBeVisible()
  await signIn(page, 'ben')
  await expect(second.getByRole('navigation')).toBeVisible()
  await second.goto('/profile')
  await expect(second.locator('#profile-name')).toHaveValue('Ben')
})

test('registering another account in one tab moves the other tab along', async ({ page, context }) => {
  await signIn(page)
  const cookies = await context.cookies()
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '')
  const answer = await page.request.post('/api/v1/invitations', { data: {}, headers: { 'X-XSRF-TOKEN': xsrf } })
  const { url } = (await answer.json()) as { url: string }
  const second = await context.newPage()
  await second.goto(`/join${new URL(url).hash}`)
  const name = `tab-${Date.now().toString(36)}`
  await second.locator('#reg-username').fill(name)
  await second.locator('#reg-name').fill(name)
  await second.locator('#reg-password').fill('a-long-password')
  await second.locator('#reg-confirm').fill('a-long-password')
  await second.getByRole('button', { name: /Konto (erstellen|anlegen)/ }).click()
  await expect(second.getByRole('navigation')).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.goto('/profile')
  await expect(page.locator('#profile-name')).toHaveValue(name)
})

test('a guest is merged into another player, whose values are then reset', async ({ page }) => {
  await signIn(page)
  const id = `${Date.now()}`.slice(-7)
  const [from, into] = [`Alt ${id}`, `Neu ${id}`]
  await page.goto('/players')
  for (const name of [from, into]) {
    await page.getByPlaceholder('Name eines Gasts').fill(name)
    await page.getByRole('button', { name: 'Gast anlegen' }).click()
    await expect(page.getByRole('button', { name })).toBeVisible()
  }

  await choosePlayers(page, 'Ada', from)
  await page.getByRole('button', { name: '301', exact: true }).click()
  await page.getByRole('button', { name: 'Match starten' }).click()
  await expect(page).toHaveURL(/\/match\//)
  const match = page.url()
  await page.waitForLoadState('networkidle')

  await page.goto('/players')
  await page.getByRole('button', { name: from }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Zusammenführen' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Zusammenführen' })).toBeDisabled()
  await dialog.getByLabel('Mit diesem Spieler').selectOption({ label: `${into} (Gast)` })
  await expect(dialog.getByText(`gehören danach zu ${into}`)).toBeVisible()
  await expectNoSidewaysScroll(page)
  await dialog.getByRole('button', { name: 'Zusammenführen' }).click()
  await page.getByRole('textbox', { name: 'Passwort' }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Bestätigen' }).click()
  await expect(page.getByText('Spieler zusammengeführt')).toBeVisible()
  await expect(page.getByRole('button', { name: from })).toHaveCount(0)
  await page.goto(match)
  await expect(page.getByText(into).first()).toBeVisible()

  // The password was confirmed a moment ago and is not asked for again.
  await page.goto('/players')
  await page.getByRole('button', { name: into }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Werte zurücksetzen' }).click()
  await expect(page.getByText(`Werte von ${into} zurücksetzen?`)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Zurücksetzen' }).click()
  await expect(page.getByText('Werte zurückgesetzt')).toBeVisible()
})

test.describe('reset everything', () => {
  test.use({ serviceWorkers: 'block' })

  test('an administrator fills DartStats with test data and is asked before anything is deleted', async ({ page }) => {
    test.slow()
    await signIn(page)
    // The other tests need the demo data. The deleting itself is tested in the backend.
    const asked: unknown[] = []
    await page.route('**/api/v1/admin/reset', async (route) => {
      asked.push(route.request().postDataJSON())
      await route.fulfill({ status: 204 })
    })
    await page.goto('/admin?area=test-data')
    // Nothing of it is to be seen without the password.
    await expect(page.getByRole('button', { name: 'Zurücksetzen' })).toHaveCount(0)
    await page.getByLabel('Passwort').fill(PASSWORD)
    await page.getByRole('button', { name: 'Öffnen' }).click()
    const everything = page.getByRole('button', { name: 'Zurücksetzen' }).nth(1)
    await everything.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(asked).toEqual([])
    await everything.click()
    await page.getByRole('dialog').getByText('Auch alle anderen Konten löschen').click()
    await expectNoSidewaysScroll(page)
    await page.getByRole('dialog').getByRole('button', { name: 'Alles löschen' }).click()
    await expect(page.getByText('Zurückgesetzt', { exact: true })).toBeVisible()
    expect(asked).toEqual([{ guests: true, accounts: true }])

    await expect(page.getByText('Demo-Modus')).toHaveCount(0)
    await page.getByRole('button', { name: 'Erzeugen' }).click()
    await expect(page.getByText('Testdaten erzeugt')).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText(/^\d+ Matches, 2 Turniere$/)).toBeVisible()
    await page.goto('/')
    await page.getByRole('link', { name: 'Demo-Modus' }).click()
    await expect(page.getByRole('button', { name: 'Löschen' })).toBeVisible()
    await expectNoSidewaysScroll(page)
    await page.getByRole('button', { name: 'Löschen' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click()
    await expect(page.getByRole('button', { name: 'Erzeugen' })).toBeVisible()
    await expect(page.getByText('Demo-Modus')).toHaveCount(0)
  })
})

test('the own statistics are only reset with the password', async ({ page }) => {
  await signIn(page, 'ben')
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Werte zurücksetzen' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Zurücksetzen' })).toBeDisabled()
  await dialog.getByLabel('Passwort').fill('nicht das richtige')
  await dialog.getByRole('button', { name: 'Zurücksetzen' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expectNoSidewaysScroll(page)
  await dialog.getByRole('button', { name: 'Abbrechen' }).click()
})

test('the page about DartStats is there for everybody, in both languages', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Was kann DartStats?' }).click()
  await expect(page).toHaveURL(/\/about$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Der ganze Dartabend auf einer Tafel' })).toBeVisible()
  await expectNoSidewaysScroll(page)
  // The leg can be finished, by the rules of the app.
  for (const dart of ['T20', 'T20', 'Bull']) await page.getByRole('button', { name: `${dart} direkt eingeben` }).first().click()
  await expect(page.getByText('Game Shot! 170, höher geht ein Checkout nicht.')).toBeVisible()
  await page.getByRole('button', { name: 'Noch einmal' }).click()
  await page.getByRole('button', { name: 'EN', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'The whole darts night on one scoreboard' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  const pictures = page.locator('.about-shot img:visible')
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded()
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  }
  await expectNoSidewaysScroll(page)
  await page.getByRole('link', { name: 'Sign in' }).first().click()
  await expect(page.getByLabel('Username')).toBeVisible()
})

test.describe('update', () => {
  // A request that passes through the service worker never reaches the answers set up here.
  test.use({ serviceWorkers: 'block' })

  test('an administrator installs an update with one button', async ({ page }) => {
    await signIn(page)
    let active = '1.0.0'
    // The server side is tested with real packages in scripts/test-installer.py.
    const answer = () => ({
      installed: { version: active, commit: null, builtAt: null },
      latest: { version: '1.1.0', publishedAt: '2027-01-01T10:00:00Z', notes: '- Neu', url: 'https://github.com/' },
      state: active === '1.1.0' ? 'current' : 'outdated', canInstall: true, reason: null, checkedAt: '2027-01-01T10:00:00Z',
      previous: active === '1.1.0' ? '1.0.0' : null, workflowUrl: 'https://github.com/', workflowRun: null, deployments: [],
    })
    await page.route('**/api/v1/admin/updates', (route) => route.fulfill({ json: answer() }))
    await page.route('**/api/v1/health', (route) => route.fulfill({ json: { status: 'ok', version: active } }))
    let confirmed = false
    await page.route('**/api/v1/me/confirm-password', async (route) => {
      confirmed = true
      await route.fulfill({ status: 204 })
    })
    await page.route('**/api/v1/admin/updates/install', async (route) => {
      if (!confirmed) return route.fulfill({ status: 403, json: { code: 'password_confirmation_required', message: '' } })
      expect(route.request().postDataJSON()).toEqual({ version: '1.1.0' })
      setTimeout(() => (active = '1.1.0'), 1000)
      await route.fulfill({ status: 202, json: { version: '1.1.0' } })
    })

    await page.goto('/admin')
    await page.getByRole('button', { name: 'Softwareaktualisierung' }).click()
    await page.getByRole('button', { name: 'Auf 1.1.0 aktualisieren' }).click()
    await page.getByRole('dialog').getByLabel('Passwort').fill(PASSWORD)
    await page.getByRole('dialog').getByRole('button', { name: 'Bestätigen' }).click()
    await expect(page.getByRole('button', { name: 'Wird aktualisiert …' })).toBeDisabled()
    await expectNoSidewaysScroll(page)
    await expect(page.getByText('DartStats ist aktualisiert.')).toBeVisible()
    await expect(page.getByRole('button', { name: /aktualisieren$/ })).toHaveCount(0)

    await page.route('**/api/v1/admin/updates/rollback', async (route) => {
      expect(route.request().postDataJSON()).toEqual({ version: '1.0.0' })
      setTimeout(() => (active = '1.0.0'), 1000)
      await route.fulfill({ status: 202, json: { version: '1.0.0' } })
    })
    await page.getByRole('button', { name: 'Zurück zu Version 1.0.0' }).click()
    await expectNoSidewaysScroll(page)
    await page.getByRole('dialog').getByRole('button', { name: 'Zurückkehren' }).click()
    await expect(page.getByText('DartStats läuft wieder mit Version 1.0.0.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Auf 1.1.0 aktualisieren' })).toBeEnabled()
  })
})

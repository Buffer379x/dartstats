import { expect, test } from '@playwright/test'
import { expectNoSidewaysScroll, PASSWORD, signIn } from './helpers'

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

test('theme and language are applied and kept', async ({ page }) => {
  await signIn(page, 'ben')
  await page.goto('/profile')
  const html = page.locator('html')
  await page.getByRole('button', { name: 'Hell', exact: true }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Dunkel', exact: true }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: /Englisch|English/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Settings|Profile/)
  await page.getByRole('button', { name: /German|Deutsch/ }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Einstellungen|Profil/)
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

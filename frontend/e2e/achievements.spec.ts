import { expect, test } from '@playwright/test'
import { confirmDetails, enter, expectNoSidewaysScroll, signIn, startMatch } from './helpers'

// Answers of the server are replaced below, which a service worker would get around in WebKit.
test.use({ serviceWorkers: 'block' })

test('a goal is set, shown at home, changed and removed', async ({ page }) => {
  await signIn(page)
  await page.goto('/profile')
  await page.getByRole('link', { name: 'Ziele und Erfolge' }).click()
  await expect(page.getByRole('heading', { name: 'Ziele und Erfolge' })).toBeVisible()
  await expect(page.getByText('Nimm dir etwas für die Woche')).toBeVisible()

  await page.getByRole('button', { name: 'Ziel setzen' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Jeden Monat' }).click()
  await dialog.getByLabel('Wie viele').fill('0')
  await expect(dialog.getByText('Eine ganze Zahl von 1 bis 9999')).toBeVisible()
  await dialog.getByLabel('Wie viele').fill('9999')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('button', { name: /Matches.*Diesen Monat.*\/9\.?999/ })).toBeVisible()
  await expectNoSidewaysScroll(page)

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Ziele' })).toBeVisible()
  await expect(page.getByText('Diesen Monat')).toBeVisible()
  await expectNoSidewaysScroll(page)

  await page.getByRole('link', { name: 'Ändern' }).click()
  await page.getByRole('button', { name: /Diesen Monat/ }).click()
  await dialog.getByLabel('Was').selectOption({ label: 'Trainingsminuten' })
  await dialog.getByLabel('Wie viele').fill('600')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  const changed = page.getByRole('button', { name: /Trainingsminuten.*\/600/ })
  await expect(changed).toBeVisible()
  await expect(page.getByRole('button', { name: /Diesen Monat/ })).toHaveCount(1)
  await changed.click()
  await dialog.getByRole('button', { name: 'Ziel entfernen' }).click()
  await expect(page.getByText('Nimm dir etwas für die Woche')).toBeVisible()
})

test('achievements lead to the match, those of others do not', async ({ page }) => {
  await signIn(page)
  await page.goto('/achievements')
  const wins = page.getByRole('group', { name: 'Siege', exact: true })
  await expect(wins.getByRole('link').first()).toBeVisible()
  await expectNoSidewaysScroll(page)
  await wins.getByRole('link').first().click()
  await expect(page).toHaveURL(/\/history\?match=/)

  const ben = await page.evaluate(async () => ((await (await fetch('/api/v1/players')).json()) as { id: string; name: string }[]).find((p) => p.name === 'Ben')!.id)
  await page.goto(`/stats?player=${ben}`)
  await page.getByRole('link', { name: 'Erfolge' }).click()
  await expect(page.getByRole('heading', { name: 'Erfolge von Ben' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Matches', exact: true })).toBeVisible()
  await expect(page.locator('.tiers a')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Ziele' })).toHaveCount(0)
})

test('what was reached first in a match is said after it', async ({ page }) => {
  await signIn(page)
  const url = await startMatch(page, '301')
  const matchId = url.split('/').at(-1)
  const at = (id: string | undefined) => ({ matchId: id, date: '2026-01-01T10:00:00Z' })
  await page.route('**/api/v1/players/*/achievements', (route) => route.fulfill({ json: [
    { kind: 'checkout', value: 121, tiers: [{ goal: 80, reached: at(matchId) }, { goal: 100, reached: at(matchId) }, { goal: 130, reached: null }] },
    { kind: 'wins', value: 7, tiers: [{ goal: 1, reached: at('another') }] },
  ] }))
  await enter(page, 180)
  await enter(page, 100)
  await enter(page, 121)
  await confirmDetails(page)
  await expect(page.getByText('Neu erreicht: Checkout ab 100')).toBeVisible()
  await expectNoSidewaysScroll(page)
  await page.getByRole('link', { name: 'Alle Erfolge' }).click()
  await expect(page.getByRole('heading', { name: 'Ziele und Erfolge' })).toBeVisible()
})

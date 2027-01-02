import { expect, test } from '@playwright/test'
import { enter, signIn, startMatch } from './helpers'

test('what happens on one device shows up on the other without touching it', async ({ page, browser, baseURL }) => {
  test.slow()
  await signIn(page)
  // The second device of the same person, with a copy of the match that was open on it.
  const context = await browser.newContext({ baseURL: baseURL!, locale: 'de-DE', viewport: { width: 390, height: 844 } })
  const second = await context.newPage()
  await signIn(second)
  const resume = second.locator('.running')

  const url = await startMatch(page, '701')
  await enter(page, 100)
  await expect(resume).toContainText('601', { timeout: 20_000 })
  await second.goto(url)
  await expect(second.getByText('Live-Ansicht')).toBeVisible()
  await second.getByRole('button', { name: 'Match verlassen' }).click()
  await expect(resume).toContainText('601')

  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('button', { name: 'Match abbrechen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Match abbrechen' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(second.getByText('601')).toBeHidden({ timeout: 20_000 })
  await context.close()
})

test('the username can be changed and is used for signing in', async ({ page }) => {
  await signIn(page, 'ben')
  const rename = async (name: string) => {
    await page.goto('/profile')
    await page.getByRole('button', { name: /^Benutzername/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Benutzername ändern' })
    await dialog.getByLabel('Neuer Benutzername').fill('ada')
    await dialog.getByLabel('Aktuelles Passwort').fill('falsch')
    await dialog.getByRole('button', { name: 'Benutzername ändern' }).click()
    await expect(dialog.getByText('Das aktuelle Passwort stimmt nicht.')).toBeVisible()
    await dialog.getByLabel('Aktuelles Passwort').fill('dartstats-demo')
    await dialog.getByRole('button', { name: 'Benutzername ändern' }).click()
    await expect(dialog.getByText('Diesen Benutzernamen gibt es schon.')).toBeVisible()
    await dialog.getByLabel('Neuer Benutzername').fill(name)
    await dialog.getByRole('button', { name: 'Benutzername ändern' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: /^Benutzername/ })).toContainText(name)
  }
  await rename('ben.neu')
  try {
    await page.getByRole('button', { name: 'Abmelden' }).click()
    // First the app looks for matches that have not been sent. Loading the page before that would stop it.
    await expect(page.getByLabel('Benutzername')).toBeVisible()
    await signIn(page, 'Ben.Neu')
  } finally {
    await rename('ben')
  }
})

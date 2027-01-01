import { expect, test } from '@playwright/test'
import { expectNoSidewaysScroll, signIn } from './helpers'

test('darts are entered, used since a day and compared', async ({ page }) => {
  await signIn(page)
  await page.goto('/profile')
  await page.getByRole('link', { name: 'Dart-Sets und Vergleich' }).click()
  await expect(page.getByRole('heading', { name: 'Ausrüstung' })).toBeVisible()
  // Left over from the same test on another screen.
  const rows = page.locator('.equipment-row')
  await expect(rows.first().or(page.getByText('Noch kein Dart-Set'))).toBeVisible()
  while (await rows.count() > 0) {
    const count = await rows.count()
    await rows.first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click()
    await page.getByRole('dialog', { name: 'Dart-Set löschen?' }).getByRole('button', { name: 'Löschen' }).click()
    await expect(rows).toHaveCount(count - 1)
  }

  const add = async (name: string, weight: string) => {
    await page.getByRole('button', { name: 'Dart-Set hinzufügen' }).click()
    await page.getByLabel('Bezeichnung').fill(name)
    await page.getByLabel('Gewicht in Gramm').fill(weight)
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(rows.filter({ hasText: name })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Dart-Set hinzufügen' }).click()
  await page.getByLabel('Gewicht in Gramm').fill('zwei')
  await expect(page.getByText('1 bis 60 Gramm')).toBeVisible()
  await page.keyboard.press('Escape')
  await add('Alte Darts', '21,5')
  await expect(rows.first()).toContainText('21,5 g')
  await expect(rows.first()).toContainText('In Gebrauch')

  // Everything in the demo data was played with them.
  await rows.first().click()
  const since = page.getByRole('button', { name: /^In Gebrauch ab: / })
  await since.click()
  const calendar = page.getByRole('group', { name: 'In Gebrauch ab' })
  // Takes back the calendar, not what was typed in the dialog around it.
  await page.keyboard.press('Escape')
  await expect(calendar).toBeHidden()
  await expect(since).toBeFocused()
  await since.click()
  await calendar.getByRole('button', { name: /Monat wählen/ }).click()
  await calendar.getByRole('button', { name: 'Ein Jahr zurück' }).click()
  await calendar.getByRole('button', { name: /^Jan/ }).click()
  await calendar.getByRole('gridcell').getByRole('button').first().click()
  await page.getByRole('button', { name: 'Übernehmen' }).click()
  await expect(page.getByRole('row', { name: /Alte Darts/ })).toBeVisible()
  await add('Neue Darts', '24')
  await expect(rows.nth(1)).toContainText('In Gebrauch')
  await expect(rows.first()).not.toContainText('In Gebrauch')
  await expectNoSidewaysScroll(page)

  await rows.first().click()
  await page.getByRole('link', { name: 'Ganze Statistik mit diesem Dart-Set' }).click()
  await expect(page).toHaveURL(/\/stats\?equipment=/)
  await expect(page.getByText('3-Dart-Average').first()).toBeVisible()
  await expectNoSidewaysScroll(page)
})

import { expect, test, type Page } from '@playwright/test'
import { confirmDetails, enter, expectNoSidewaysScroll, signIn, startMatch } from './helpers'

/** The browsers of the tests have no voices of their own. */
async function giveVoice(page: Page, localService: boolean): Promise<void> {
  await page.addInitScript((local) => {
    const said: string[] = []
    const voice = { name: 'Anna', lang: 'de-DE', localService: local, default: true }
    Object.assign(window, { said, SpeechSynthesisUtterance: class { text: string; constructor(text: string) { this.text = text } } })
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speaking: false, pending: false, getVoices: () => [voice], cancel: () => {}, speak: (u: { text: string }) => { if (u.text) said.push(u.text) } },
    })
  }, localService)
}
const said = (page: Page) => page.evaluate(() => (window as unknown as { said: string[] }).said)

test('the device calls the scores once it is switched on', async ({ page }) => {
  await giveVoice(page, true)
  await page.addInitScript(() => localStorage.setItem('dartstats.caller.voice', 'device'))
  await signIn(page)
  await startMatch(page, '301')
  await enter(page, 60)
  await enter(page, 41)
  expect(await said(page)).toEqual([])
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('switch', { name: 'Ergebnisse ansagen' }).click()
  await expectNoSidewaysScroll(page)
  await page.keyboard.press('Escape')
  await enter(page, 180)
  await enter(page, 100)
  await expect.poll(() => said(page)).toEqual(['Game on', '180', '100', 'Ada braucht 61'])
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('switch', { name: 'Spielernamen ansagen' }).click()
  await page.keyboard.press('Escape')
  await enter(page, 61)
  await confirmDetails(page)
  await expect.poll(async () => (await said(page)).at(-1)).toBe('Game Shot und das Match')
  // It is remembered on this device.
  await page.goto('/profile')
  await expect(page.getByRole('switch', { name: 'Spielernamen ansagen' })).not.toBeChecked()
})

test('a recorded voice is fetched once it is wanted, a voice that needs the internet is not offered', async ({ page }) => {
  await giveVoice(page, false)
  const fetched: string[] = []
  page.on('response', (r) => { if (r.url().endsWith('.mp3')) fetched.push(`${r.status()} ${new URL(r.url()).pathname.replace(/-[^-]+\.mp3$/, '')}`) })
  await signIn(page)
  await page.goto('/profile')
  const voice = page.getByLabel('Stimme', { exact: true })
  await expect(voice).toBeHidden()
  expect(fetched).toEqual([])
  await page.getByRole('switch', { name: 'Ergebnisse ansagen' }).click()
  await expect(voice.getByRole('option')).toHaveText(['Caller', 'Ruhig', 'Klar'])
  await expect(page.getByRole('switch', { name: 'Spielernamen ansagen' })).toBeDisabled()
  await expect.poll(() => fetched).toEqual(['200 /assets/caller-de'])
  await voice.selectOption('klar')
  await expect.poll(() => fetched).toEqual(['200 /assets/caller-de', '200 /assets/klar-de'])
  await expectNoSidewaysScroll(page)
  // From now on it comes from this device.
  await page.reload()
  await expect(voice).toHaveValue('klar')
  await startMatch(page, '301')
  await enter(page, 60)
  await expect(page.getByTestId('score-0')).toHaveText('241')
  expect(fetched).toHaveLength(2)
  expect(await said(page)).toEqual([])
})

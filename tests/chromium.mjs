import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
export function launch() {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  return chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH ?? (existsSync(chrome) ? chrome : undefined),
  })
}
export async function identify(page, name) {
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await page.getByPlaceholder('e.g. Jane Doe').fill(name)
  await page.getByRole('button', { name: 'Start reviewing' }).click()
  await page.getByRole('button', { name: 'Pin', exact: true }).waitFor()
}
export async function pin(page, message, shared = true, position = { x: 20, y: 18 }) {
  await page.getByRole('button', { name: 'Pin', exact: true }).click()
  await page.locator('h1').click({ position })
  await page.getByPlaceholder('Write your review…').fill(message)
  const write = shared
    ? page.waitForResponse((r) => r.request().method() === 'PUT' && r.status() === 200)
    : null
  await page.getByRole('button', { name: 'Comment', exact: true }).click()
  if (write) await write
  await page.locator('.an-card').filter({ hasText: message }).waitFor()
}

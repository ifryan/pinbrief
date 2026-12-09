import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { createHub } from '../apps/hub/service.ts'
import { createSite } from '../examples/static-html/site.mjs'
import { validateExport } from '../packages/widget/dist/export.js'
import { listen, close, widget } from './helpers.mjs'
import { launch, identify, pin } from './chromium.mjs'

await mkdir('.scratch', { recursive: true })
const browser = await launch()
let hub,
  site,
  now = Date.now()
try {
  // The demo and Hub run on separate ephemeral ports, with the real production handlers.
  let serve
  const { createServer } = await import('node:http')
  site = createServer((req, res) => serve.emit('request', req, res))
  const base = await listen(site)
  hub = createHub({
    database: ':memory:',
    clock: () => now,
    projects: { storefront: { origins: [base] } },
    widget,
  })
  const remote = await listen(hub)
  serve = createSite(remote)
  const errors = []
  const context = async () => {
    const ctx = await browser.newContext({
      viewport: { width: 1180, height: 780 },
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => errors.push(e.message))
    return page
  }
  const maya = await context(),
    leo = await context()
  await maya.goto(base + '/?preview=1')
  await identify(maya, 'Maya')
  await pin(maya, 'Keep the guide title on two lines on small screens.')
  const rootId = await maya.locator('.an-card').getAttribute('data-id')
  await maya.goto(base + '/pricing')
  await maya.locator('#__an_launch').click()
  await pin(maya, 'Show the notebook count beside each edition.')
  const pricingId = await maya.locator('.an-card').getAttribute('data-id')
  const resolved = maya.waitForResponse((r) => r.request().method() === 'PUT' && r.status() === 200)
  await maya.getByRole('button', { name: 'Resolve', exact: true }).click()
  await resolved
  await leo.goto(base)
  await identify(leo, 'Leo')
  await leo.getByRole('button', { name: 'Comments', exact: true }).click()
  const thread = leo.locator('.an-card[data-id="' + rootId + '"]')
  await thread.waitFor()
  assert.equal(await thread.getByRole('button', { name: /^(Resolve|Edit|Delete)$/ }).count(), 0)
  await thread.getByRole('button', { name: 'Reply', exact: true }).click()
  await thread
    .getByPlaceholder(/Reply…/)
    .fill('Confirmed on the narrow layout. The title wraps after “day”.')
  const sent = leo.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/replies') && r.status() === 200,
  )
  await thread.getByPlaceholder(/Reply…/).press('Control+Enter')
  await sent
  async function download(page, label) {
    const loading = page.waitForEvent('download')
    await page.getByRole('button', { name: label, exact: true }).click()
    const file = await loading
    assert.match(file.suggestedFilename(), /^pinbrief-storefront-\d{4}-\d{2}-\d{2}\.(json|md)$/)
    return readFile(await file.path(), 'utf8')
  }
  const all = JSON.parse(await download(leo, 'Download JSON'))
  assert.ok(validateExport(all))
  assert.equal(all.scope, 'shared')
  assert.deepEqual(
    all.pages.map((p) => p.path),
    ['/', '/pricing'],
  )
  assert.equal(all.pages[0].threads[0].replies[0].author.displayName, 'Leo')
  assert.equal(all.pages[0].threads[0].viewport.width, 1180)
  assert.equal(all.pages[0].threads[0].anchor.selector, '#edition')
  const md = await download(leo, 'Download Markdown')
  assert.match(md, /## \/pricing/)
  await leo.getByRole('button', { name: 'Copy Markdown' }).click()
  await leo.getByText('Markdown copied', { exact: true }).waitFor()
  assert.equal(await leo.evaluate(() => navigator.clipboard.readText()), md)
  await leo.getByLabel('Export status').selectOption('open')
  const open = JSON.parse(await download(leo, 'Download JSON'))
  assert.deepEqual(
    open.pages.map((p) => p.path),
    ['/'],
  )
  const first = await leo.screenshot()
  // Expire the real database sessions and retry through the same browser identities.
  now += 16 * 60000
  const renewed = leo.waitForResponse((r) => r.url().endsWith('/sessions') && r.status() === 200)
  await download(leo, 'Download JSON')
  await renewed
  // Client-side navigation changes the route before the poll returns. The recorded selector is now missing.
  await leo.evaluate((id) => {
    document.querySelector('main').removeAttribute('id')
    history.pushState(null, '', '/pricing#an=' + id)
  }, pricingId)
  await leo
    .locator('.an-card.an-active[data-id="' + pricingId + '"]')
    .getByText('Recorded location: #edition')
    .waitFor()
  await leo.goto(base + '/pricing#an=' + pricingId)
  await leo.locator('#__an_panel.an-open .an-card.an-active[data-id="' + pricingId + '"]').waitFor()
  await maya.goto(base + '/#an=' + rootId)
  await maya.locator('#__an_panel.an-open .an-card.an-active .an-reply').waitFor()
  assert.equal(await maya.getByTitle('Delete reply').count(), 0)
  const viewer = await context()
  await viewer.setContent(
    '<main style="padding:24px 40px;background:#fffdf8;color:#26372d"><h1 style="font:32px Georgia">Agent export</h1><pre style="font:15px/1.5 monospace;white-space:pre-wrap"></pre></main>',
  )
  await viewer.locator('pre').evaluate((el, text) => {
    el.textContent = text
  }, md)
  const second = await viewer.screenshot()
  let jpeg
  for (const quality of [78, 68, 58, 48]) {
    jpeg = await sharp({ create: { width: 1180, height: 1560, channels: 3, background: 'white' } })
      .composite([
        { input: first, top: 0, left: 0 },
        { input: second, top: 780, left: 0 },
      ])
      .jpeg({ quality, mozjpeg: true })
      .toBuffer()
    if (jpeg.length <= 150000) break
  }
  assert.ok(jpeg.length <= 150000)
  const local = await context(),
    requests = []
  local.on('request', (r) => {
    if (r.url().startsWith(remote + '/')) requests.push(r.url())
  })
  await local.goto(base.replace('localhost', '127.0.0.1'))
  await local.waitForLoadState('networkidle')
  assert.equal(await local.locator('#__an_host').count(), 0)
  assert.deepEqual(requests, [])
  await local.goto(base + '/local')
  await identify(local, 'Maya')
  await pin(local, 'Keep this note on this device.', false)
  const snapshot = JSON.parse(await download(local, 'Download JSON'))
  assert.ok(validateExport(snapshot))
  assert.equal(snapshot.scope, 'local')
  assert.equal(snapshot.pages[0].path, '/local')
  await local.evaluate(() => history.pushState(null, '', '/local/notes'))
  await pin(local, 'Keep local pages together.', false)
  const crossLocal = JSON.parse(await download(local, 'Download JSON'))
  assert.deepEqual(
    crossLocal.pages.map((p) => p.path),
    ['/local', '/local/notes'],
  )
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  await maya.getByRole('button', { name: 'Close comments panel' }).click()
  await maya.context().setOffline(true)
  await pin(maya, 'An offline edit survives reconnect.', false, { x: 120, y: 30 })
  await maya.locator('#__an_syncnote[data-state="offline"]').waitFor()
  const synced = maya.waitForResponse((r) => r.request().method() === 'PUT' && r.status() === 200)
  await maya.getByRole('button', { name: 'Retry sync' }).waitFor()
  await maya.context().setOffline(false)
  await synced
  await maya.locator('#__an_syncnote[data-state="idle"]').waitFor()
  const withOffline = JSON.parse(await download(maya, 'Download JSON'))
  assert.ok(
    withOffline.pages[0].threads.some((t) => t.body === 'An offline edit survives reconnect.'),
  )
  const location = process.env.ACCEPTANCE_JPEG ?? '/tmp/pinbrief-v1-verify.jpg'
  await (await import('node:fs/promises')).writeFile(location, jpeg)
  console.log(
    'PASS two reviewers, two routes, replies, creator permissions, deep links, cross-route export, filters, clipboard, local and denied-host zero requests. JPEG ' +
      jpeg.length +
      ' bytes: ' +
      location,
  )
} finally {
  await browser.close()
  if (hub) await close(hub)
  if (site) await close(site)
}

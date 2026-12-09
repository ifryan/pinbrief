import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { join, resolve, relative } from 'node:path'
import { createHub } from '../apps/hub/service.ts'
import { listen, close, widget } from './helpers.mjs'
import { launch, identify, pin } from './chromium.mjs'

const root = resolve('.'),
  example = resolve('examples/nextjs')
const require = createRequire(example + '/package.json'),
  next = require.resolve('next/dist/bin/next')
await mkdir('.scratch', { recursive: true })
const audit = resolve(await mkdtemp('.scratch/release-'))
const app = join(audit, 'app')
await cp(example, app, {
  recursive: true,
  filter: (path) =>
    !/(?:^|[/\\\\])(?:node_modules|\.next|\.env(?:\..*)?|next-env\.d\.ts|.*\.tsbuildinfo)(?:[/\\\\]|$)/.test(
      relative(example, path),
    ),
})
await symlink(join(example, 'node_modules'), join(app, 'node_modules'), 'dir')
const reserve = createServer(),
  base = await listen(reserve),
  port = String(reserve.address().port)
await close(reserve)
const hub = createHub({
  database: ':memory:',
  projects: { storefront: { origins: [base] } },
  widget,
})
const remote = await listen(hub)
const markers =
  /pinbrief|@reviewjs[+/]annotate|packages\/(?:widget|react)\/(?:dist|src)\/|[/\\\\]annotate[-.]|__an_host|__an_panel|annotate:sync|review\.preview\.tsx/i
async function scan(dir) {
  let count = 0,
    hits = []
  for (const d of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, d.name)
    if (d.isDirectory()) {
      if (['cache', 'diagnostics', 'types'].includes(d.name)) continue
      const result = await scan(p)
      count += result.count
      hits.push(...result.hits)
    } else if (d.name !== 'trace' && !d.name.endsWith('.tsbuildinfo')) {
      // Next embeds absolute checkout paths even in a build of an empty site.
      // Remove that exact directory prefix; package names under it still match.
      const data = (await readFile(p))
        .toString()
        .replaceAll(encodeURIComponent(root + '/'), '<checkout>/')
        .replaceAll(root + '/', '<checkout>/')
        .replaceAll('"' + root + '"', '"<checkout>"')
      count++
      if (markers.test(relative(dir, p)) || markers.test(data))
        hits.push(
          relative(root, p) +
            ': ' +
            data.slice(Math.max(0, data.search(markers) - 50), data.search(markers) + 80),
        )
    }
  }
  return { count, hits }
}
let browser
try {
  browser = await launch()
  for (const target of ['production', 'preview']) {
    const env = {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      RELEASE_AUDIT_DIR: join(audit, target),
      NEXT_PUBLIC_REVIEW_HUB: remote,
    }
    delete env.PINBRIEF_RELEASE_TARGET
    if (target === 'preview') env.PINBRIEF_RELEASE_TARGET = 'preview'
    await rm(join(app, '.next'), { recursive: true, force: true })
    execFileSync(process.execPath, [next, 'build', '--webpack'], {
      cwd: app,
      env,
      stdio: 'inherit',
    })
    const inventory = await scan(env.RELEASE_AUDIT_DIR),
      payload = await scan(join(app, '.next'))
    try {
      const assets = await scan(join(app, 'public'))
      payload.count += assets.count
      payload.hits.push(...assets.hits)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    assert.ok(inventory.count >= 2)
    if (target === 'production') {
      assert.deepEqual(inventory.hits, [])
      assert.deepEqual(payload.hits, [])
    } else {
      assert.ok(inventory.hits.length)
      assert.ok(payload.hits.some((p) => p.includes('static/chunks')))
    }
    const server = spawn(process.execPath, [next, 'start', '-p', port], {
      cwd: app,
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const ended = once(server, 'exit')
    try {
      await Promise.race([
        new Promise((ok) => {
          server.stdout.on('data', (chunk) => {
            if (chunk.toString().includes('Ready')) ok()
          })
        }),
        ended.then(() => {
          throw Error('Next exited before startup')
        }),
        new Promise((_, reject) =>
          AbortSignal.timeout(30000).addEventListener('abort', () =>
            reject(Error('Next startup timed out')),
          ),
        ),
      ])
      const context = await browser.newContext(),
        page = await context.newPage(),
        requests = []
      page.on('request', (r) => {
        if (r.url().startsWith(remote + '/') || r.url().endsWith('/widget.js'))
          requests.push(r.url())
      })
      await page.goto(base)
      await page.waitForLoadState('networkidle')
      if (target === 'production') {
        assert.equal(await page.locator('#__an_host').count(), 0)
        assert.deepEqual(requests, [])
      } else {
        await identify(page, 'Maya')
        await pin(page, 'Review this edition.')
        await page.goto(base.replace('localhost', '127.0.0.1'))
        const before = requests.length
        await page.waitForLoadState('networkidle')
        assert.equal(await page.locator('#__an_host').count(), 0)
        assert.equal(requests.length, before)
      }
      await context.close()
      console.log(
        target +
          ' PASS: ' +
          inventory.count +
          ' module inventories, ' +
          payload.count +
          ' output files, ' +
          payload.hits.length +
          ' files with widget references; real browser gate passed',
      )
    } finally {
      server.kill('SIGTERM')
      await ended
    }
  }
} finally {
  await browser?.close()
  await close(hub)
  await rm(audit, { recursive: true, force: true })
}

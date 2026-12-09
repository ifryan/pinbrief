import { once } from 'node:events'
import { resolve } from 'node:path'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createHub } from '../apps/hub/service.ts'
export const origin = 'https://preview.example.org'
export const widget = resolve('packages/widget/dist/widget.js')
export async function listen(server, port = 0) {
  server.listen(port)
  await once(server, 'listening')
  return 'http://localhost:' + server.address().port
}
export function close(server) {
  return new Promise((ok, fail) => server.close((err) => (err ? fail(err) : ok())))
}
export async function fixture(t, opts = {}) {
  await mkdir('.scratch', { recursive: true })
  const dir = await mkdtemp('.scratch/hub-')
  let now = Date.parse('2026-01-01T00:00:00Z')
  const options = {
    database: resolve(dir, 'test.sqlite'),
    projects: { shop: { origins: [origin] }, other: { origins: [origin] } },
    widget,
    clock: () => now,
    ...opts,
  }
  let server = createHub(options),
    url = await listen(server)
  t.after(async () => {
    await close(server)
    await rm(dir, { recursive: true, force: true })
  })
  async function request(path, { method = 'GET', token, data, headers = {}, site = origin } = {}) {
    return fetch(url + path, {
      method,
      headers: {
        ...(site ? { Origin: site } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(data ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: data ? JSON.stringify(data) : undefined,
    })
  }
  async function enroll(name = 'Maya', project = 'shop') {
    return (
      await request('/api/projects/' + project + '/sessions', {
        method: 'POST',
        data: { displayName: name },
      })
    ).json()
  }
  const write = (token, method, tail, data, key = crypto.randomUUID(), project = 'shop') =>
    request('/v1/annotate/reviews/' + project + '/comments/' + tail, {
      method,
      token,
      data,
      headers: { 'Idempotency-Key': key },
    })
  return {
    request,
    enroll,
    write,
    tick: (ms) => {
      now += ms
    },
    restart: async () => {
      await close(server)
      server = createHub(options)
      url = await listen(server)
    },
    db: options.database,
  }
}
export function record(id = 'thread', page = '/') {
  return {
    schema: 2,
    id,
    page,
    url: origin + page + '?preview=on#details',
    type: 'pin',
    text: 'Move the title',
    color: '#226655',
    status: 'open',
    visibility: 'shared',
    author: 'Maya',
    authorId: null,
    anchor: null,
    geom: { kind: 'pin', selector: '#title', x: 0.5, y: 0.2 },
    viewport: { width: 1200, height: 750, dpr: 2 },
    replies: [],
    createdAt: '2026-01-01T12:00:00.000Z',
    updatedAt: '2026-01-01T12:00:00.000Z',
  }
}

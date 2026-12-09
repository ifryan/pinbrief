import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { fixture, record, origin } from './helpers.mjs'
const comments = '/v1/annotate/reviews/shop/comments?page=%2F',
  sessions = '/api/projects/shop/sessions'
test('enroll, renew, enforce access and handle expiry, store digests only', async (t) => {
  const f = await fixture(t),
    s = await f.enroll()
  assert.equal(s.reviewer.role, 'reviewer')
  const db = new DatabaseSync(f.db, { readOnly: true })
  const row = [
    db.prepare('SELECT * FROM sessions').get(),
    db.prepare('SELECT * FROM access_credentials').get(),
  ]
  db.close()
  assert.ok(
    !JSON.stringify(row).includes(s.accessCredential) &&
      !JSON.stringify(row).includes(s.renewalHandle),
  )
  assert.equal(
    (
      await f.request(sessions, {
        method: 'POST',
        data: { displayName: 'Maya', renewalHandle: s.renewalHandle },
      })
    ).status,
    400,
  )
  f.tick(15 * 60000)
  assert.equal((await f.request(comments, { token: s.accessCredential })).status, 401)
  const renew = () =>
    f.request(sessions, { method: 'POST', data: { renewalHandle: s.renewalHandle } })
  const fresh = await (await renew()).json()
  assert.deepEqual(fresh.reviewer, s.reviewer)
  assert.equal((await f.request(comments, { token: fresh.accessCredential })).status, 200)
  f.tick(30 * 86400000)
  assert.equal((await renew()).status, 401)
})
test('exact Origin, credential-free preflight, malformed routes and metadata', async (t) => {
  const f = await fixture(t),
    { accessCredential: token } = await f.enroll()
  for (const site of [null, origin + ':443', 'https://another.example.org']) {
    const res = await f.request(sessions, { method: 'OPTIONS', site })
    assert.equal(res.status, 403)
    assert.equal(res.headers.get('access-control-allow-origin'), null)
  }
  const pre = await f.request(comments, { method: 'OPTIONS' })
  assert.equal(pre.status, 204)
  assert.equal(pre.headers.get('vary'), 'Origin')
  assert.equal(pre.headers.get('access-control-allow-credentials'), null)
  for (const fields of [
    { url: 'https://other.example.org/' },
    { page: '//x' },
    { viewport: { width: 0, height: 1, dpr: 1 } },
    { text: 'x'.repeat(5001) },
    { type: 'shape' },
    { visibility: 'private' },
  ])
    assert.equal((await f.write(token, 'PUT', 'thread', { ...record(), ...fields })).status, 400)
})
test('isolate identical thread IDs and routes across projects', async (t) => {
  const f = await fixture(t),
    a = (await f.enroll()).accessCredential,
    b = (await f.enroll('Leo', 'other')).accessCredential
  for (const [token, p] of [
    [a, 'shop'],
    [b, 'other'],
  ])
    assert.equal(
      (await f.write(token, 'PUT', 'thread', { ...record(), text: p }, undefined, p)).status,
      200,
    )
  assert.equal((await f.request(comments, { token: b })).status, 401)
  for (const [token, p] of [
    [a, 'shop'],
    [b, 'other'],
  ]) {
    const r = await f.request('/api/projects/' + p + '/export?format=json', { token })
    const threads = (await r.json()).pages[0].threads
    assert.equal(threads.length, 1)
    assert.equal(threads[0].body, p)
  }
})
test('idempotent mutations, ETags, stale conflicts and tombstones', async (t) => {
  const f = await fixture(t),
    token = (await f.enroll()).accessCredential
  const put = (data, key) => f.write(token, 'PUT', 'thread', data, key)
  const c = (await (await put(record(), 'first')).json()).comment
  assert.equal(c.url, origin + '/')
  const list = await f.request(comments, { token }),
    tag = list.headers.get('etag')
  assert.equal(
    (await f.request(comments, { token, headers: { 'If-None-Match': tag } })).status,
    304,
  )
  const updated = (await (await put({ ...c, text: 'Updated' }, 'second')).json()).comment
  assert.deepEqual((await (await put(record(), 'first')).json()).comment, c)
  const stale = await put(c, 'third')
  assert.equal(stale.status, 409)
  assert.deepEqual((await stale.json()).comment, updated)
  assert.equal(
    (await f.request(comments, { token, headers: { 'If-None-Match': tag } })).status,
    200,
  )
  assert.equal((await f.write(token, 'DELETE', 'thread', undefined, 'remove')).status, 204)
  assert.equal((await f.write(token, 'DELETE', 'thread', undefined, 'remove')).status, 204)
  assert.equal((await put(c, 'again')).status, 410)
})
test('owner-only mutations, author-only reply removal, concurrent reply deduplication and restart', async (t) => {
  const f = await fixture(t),
    a = (await f.enroll()).accessCredential,
    b = (await f.enroll('Maya')).accessCredential
  const c = (await (await f.write(a, 'PUT', 'thread', record())).json()).comment
  for (const method of ['PUT', 'DELETE'])
    assert.equal(
      (
        await f.write(
          b,
          method,
          'thread',
          method === 'PUT' ? { ...c, status: 'resolved' } : undefined,
        )
      ).status,
      403,
    )
  const replies = await Promise.all(
    [
      ['a', a],
      ['b', b],
      ['b', b],
    ].map(([id, token]) => f.write(token, 'POST', 'thread/replies', { id, text: id })),
  )
  assert.ok(replies.every((r) => r.status === 200))
  await f.restart()
  const loaded = (await (await f.request(comments, { token: b })).json()).comments[0]
  assert.deepEqual(loaded.replies.map((r) => r.id).sort(), ['a', 'b'])
  assert.equal((await f.write(a, 'DELETE', 'thread/replies/b')).status, 403)
  assert.equal((await f.write(b, 'DELETE', 'thread/replies/b')).status, 204)
  const history = await f.request('/v1/annotate/reviews/shop/comments/thread/activity', {
    token: b,
  })
  assert.equal((await history.json()).events.length, 4)
})
test('export media, filename, cache controls, unsupported filters', async (t) => {
  const f = await fixture(t),
    token = (await f.enroll()).accessCredential
  const get = (q) => f.request('/api/projects/shop/export' + q, { token })
  const md = await get('')
  assert.match(md.headers.get('content-type'), /text\/markdown/)
  assert.equal(md.headers.get('cache-control'), 'no-store')
  assert.match(md.headers.get('content-disposition'), /pinbrief-shop-2026-01-01.md/)
  for (const q of ['?format=text', '?status=closed', '?invalid=1'])
    assert.equal((await get(q)).status, 400)
})
test('rate limit returns Retry-After and permits requests in next window', async (t) => {
  const f = await fixture(t, { rate: 1 })
  await f.enroll()
  const r = await f.request(sessions, { method: 'POST', data: { displayName: 'Leo' } })
  assert.equal(r.status, 429)
  assert.equal(r.headers.get('retry-after'), '60')
  f.tick(60000)
  assert.ok((await f.enroll()).reviewer)
})

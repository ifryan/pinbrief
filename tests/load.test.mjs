import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, record } from './helpers.mjs'
test('conditional reads for 100 active tabs with project feedback', async (t) => {
  const f = await fixture(t, { rate: 10000 }),
    token = (await f.enroll()).accessCredential
  for (let i = 0; i < 60; i++) {
    const id = 'thread-' + i
    assert.equal((await f.write(token, 'PUT', id, record(id))).status, 200)
    for (let j = 0; j < 3; j++)
      assert.equal(
        (
          await f.write(token, 'POST', id + '/replies', {
            id: 'reply-' + j,
            text: 'Reviewed the page at this viewport.',
          })
        ).status,
        200,
      )
  }
  const path = '/v1/annotate/reviews/shop/comments?page=%2F'
  const res = await f.request(path, { token }),
    tag = res.headers.get('etag'),
    data = await res.json()
  assert.equal(data.comments.length, 60)
  assert.equal(data.comments.flatMap((x) => x.replies).length, 180)
  const started = performance.now()
  const latencies = await Promise.all(
    Array.from({ length: 100 }, async () => {
      const begin = performance.now()
      const r = await f.request(path, { token, headers: { 'If-None-Match': tag } })
      assert.equal(r.status, 304)
      assert.equal(await r.text(), '')
      return performance.now() - begin
    }),
  )
  latencies.sort((a, b) => a - b)
  t.diagnostic(
    '100 concurrent conditional reads, 60 threads and 180 replies: ' +
      Math.round(performance.now() - started) +
      ' ms total, p95 ' +
      Math.round(latencies[94]) +
      ' ms on loopback',
  )
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeExport,
  renderMarkdown,
  renderJSON,
  validateExport,
} from '../packages/widget/dist/export.js'
import { record } from './helpers.mjs'
const options = {
  project: 'shop',
  scope: 'shared',
  statusFilter: 'all',
  exportedAt: '2026-01-01T00:00:00.000Z',
}
test('2020-12 schema validates canonical output and rejects extra identity data', () => {
  const data = normalizeExport(options, [record()])
  assert.ok(validateExport(JSON.parse(renderJSON(data))))
  assert.equal(data.pages[0].threads[0].deepLink, 'https://preview.example.org/#an=thread')
  data.pages[0].threads[0].author.id = 'unexpected'
  assert.equal(validateExport(data), false)
})
test('stable ordering for paths, threads and replies', () => {
  const a = record('a'),
    z = record('z', '/shop')
  a.replies = ['z', 'a'].map((id) => ({ id, author: 'Leo', text: 'OK', createdAt: a.createdAt }))
  const rows = [record('b'), z, a],
    data = normalizeExport(options, rows)
  assert.deepEqual(data, normalizeExport(options, rows.reverse()))
  assert.deepEqual(
    data.pages.map((p) => p.path),
    ['/', '/shop'],
  )
  assert.deepEqual(
    data.pages[0].threads.map((t) => t.id),
    ['a', 'b'],
  )
  assert.deepEqual(
    data.pages[0].threads[0].replies.map((t) => t.id),
    ['a', 'z'],
  )
})
test('reviewer markup, multiline headings and image syntax stay quoted', () => {
  const r = record()
  r.text = 'first\n===\n# Heading\r\n![image](https://example.org/i)\n<img>'
  r.author = 'Name\n## Title'
  const md = renderMarkdown(normalizeExport(options, [r]))
  assert.doesNotMatch(md, /^# Heading|^## Title|!\[|<img>/m)
  assert.ok(md.includes('> \\# Heading'))
  assert.doesNotMatch(md, /^> ===$/m)
})
test('status filters, private records, legacy metadata and empty export', () => {
  const r = record()
  delete r.viewport
  r.status = 'resolved'
  const empty = normalizeExport({ ...options, statusFilter: 'open' }, [
    r,
    { ...r, status: 'open', visibility: 'private' },
    { ...r, status: 'open', deleted: true },
  ])
  assert.deepEqual(empty.pages, [])
  assert.match(renderMarkdown(empty), /No threads/)
  assert.equal(normalizeExport(options, [r]).pages[0].threads[0].viewport, null)
})

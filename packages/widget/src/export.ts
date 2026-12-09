import type { AnnotateComment } from '@reviewjs/annotate'
import check from './generated/validate.cjs'

export interface Author {
  displayName: string
}
export interface Viewport {
  width: number
  height: number
  dpr: number | null
}
type Space = 'anchor-box' | 'document-box'
export type Geometry =
  | { kind: 'pin'; space: Space; x: number; y: number }
  | { kind: 'circle' | 'rect'; space: Space; x: number; y: number; width: number; height: number }
  | { kind: 'pen'; space: Space; points: [number, number][] }
export interface Anchor {
  selector: string | null
  text: { exact: string; prefix: string; suffix: string } | null
  geometry: Geometry | null
}
export interface Reply {
  id: string
  author: Author
  body: string
  createdAt: string
}
export interface Thread extends Reply {
  type: AnnotateComment['type']
  status: AnnotateComment['status']
  updatedAt: string
  pageUrl: string
  deepLink: string
  viewport: Viewport | null
  anchor: Anchor | null
  replies: Reply[]
}
export interface Page {
  path: string
  threads: Thread[]
}
export interface Export {
  schemaVersion: 1
  project: string
  exportedAt: string
  scope: 'local' | 'shared'
  statusFilter: 'open' | 'all'
  pages: Page[]
}
export type WireComment = AnnotateComment & {
  deleted?: boolean
  viewport?: Viewport | null
  selector?: string | null
}
export function validateExport(value: unknown): value is Export {
  return check(value)
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const ordered = (a: Reply, b: Reply) => compare(a.createdAt, b.createdAt) || compare(a.id, b.id)
function anchorOf(c: WireComment): Anchor | null {
  const g = c.geom
  const selector = c.selector || g?.selector || null
  const space = !g?.selector || g.selector === 'body' ? 'document-box' : 'anchor-box'
  let geometry: Geometry | null = null
  if (g?.kind === 'pen')
    geometry = { kind: g.kind, space, points: g.points.map(([x, y]) => [x, y]) }
  else if (g?.kind === 'pin') geometry = { kind: g.kind, space, x: g.x, y: g.y }
  else if (g?.kind === 'rect' || g?.kind === 'circle')
    geometry = { kind: g.kind, space, x: g.x, y: g.y, width: g.w, height: g.h }
  const text = c.anchor && {
    exact: c.anchor.exact,
    prefix: c.anchor.prefix,
    suffix: c.anchor.suffix,
  }
  return selector || geometry || text ? { selector, geometry, text } : null
}
export function normalizeExport(
  options: Pick<Export, 'project' | 'scope' | 'statusFilter'> & { exportedAt?: string },
  records: WireComment[],
): Export {
  const pages = new Map<string, Thread[]>()
  for (const c of records) {
    if (
      c.deleted ||
      c.visibility === 'private' ||
      (options.statusFilter === 'open' && ['resolved', 'wont_fix'].includes(c.status))
    )
      continue
    const url = new URL(c.url)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      throw Error('Invalid page URL')
    const path = url.pathname
    const pageUrl = url.origin + path
    const thread: Thread = {
      id: c.id,
      type: c.type,
      status: c.status,
      author: { displayName: c.author },
      createdAt: new Date(c.createdAt).toISOString(),
      updatedAt: new Date(c.updatedAt).toISOString(),
      pageUrl,
      deepLink: pageUrl + '#an=' + encodeURIComponent(c.id),
      viewport: c.viewport
        ? {
            width: c.viewport.width,
            height: c.viewport.height,
            dpr: c.viewport.dpr,
          }
        : null,
      anchor: anchorOf(c),
      body: c.text,
      replies: c.replies
        .map((r) => ({
          id: r.id,
          author: { displayName: r.author },
          body: r.text,
          createdAt: new Date(r.createdAt).toISOString(),
        }))
        .sort(ordered),
    }
    if (!pages.has(path)) pages.set(path, [])
    pages.get(path)!.push(thread)
  }
  const result: Export = {
    schemaVersion: 1,
    project: options.project,
    scope: options.scope,
    statusFilter: options.statusFilter,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    pages: [...pages.keys()]
      .sort(compare)
      .map((path) => ({ path, threads: pages.get(path)!.sort(ordered) })),
  }
  if (!validateExport(result)) throw Error('Feedback does not match the PinBrief V1 schema')
  return result
}
export function renderJSON(data: Export) {
  return JSON.stringify(data, null, 2) + '\n'
}
// Encode Markdown punctuation even at the start of a line. All reviewer line breaks stay inside quotes.
const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_\[\]#!|~]/g, (c) => '\\' + c)
    .replace(
      /^([ \t]*)([-+=]+|\d+[.)])(?=[ \t]|$)/gm,
      (_, space, marker) => space + marker.slice(0, -1) + '\\' + marker.slice(-1),
    )
const code = (value: string) => {
  const ticks = '`'.repeat(
    Math.max(0, ...Array.from(value.matchAll(/`+/g), (m) => m[0].length)) + 1,
  )
  return ticks + ' ' + value.replace(/\s+/g, ' ') + ' ' + ticks
}
const inline = (s: string) => escape(s.replace(/\s+/g, ' '))
const quote = (name: string, s: string) =>
  '> ' + inline(name) + ': ' + escape(s).replace(/\r\n?|\n/g, '\n> ')
export function renderMarkdown(data: Export) {
  const lines = [
    '# PinBrief review — ' + data.project,
    '',
    'Scope: ' + data.scope + ' · Filter: ' + data.statusFilter + ' · ' + data.exportedAt.slice(0, 10),
  ]
  if (!data.pages.length) lines.push('', 'No threads match this filter.')
  for (const page of data.pages) {
    lines.push('', '## ' + inline(page.path))
    for (const t of page.threads) {
      lines.push(
        '',
        '### ' + inline(t.id) + ' · ' + t.type + ' · ' + t.status,
        '',
        '- Author: ' + inline(t.author.displayName),
      )
      if (t.viewport)
        lines.push(
          '- Viewport: ' +
            t.viewport.width +
            ' × ' +
            t.viewport.height +
            ' CSS px · DPR ' +
            (t.viewport.dpr ?? 'unknown'),
        )
      if (t.anchor?.selector) lines.push('- Selector: ' + code(t.anchor.selector))
      if (t.anchor?.text)
        for (const [key, value] of Object.entries(t.anchor.text))
          lines.push('- ' + key + ': ' + code(value))
      if (t.anchor?.geometry) lines.push('- Geometry: ' + code(JSON.stringify(t.anchor.geometry)))
      lines.push('- Reproduce: <' + t.deepLink + '>', '', quote(t.author.displayName, t.body))
      for (const r of t.replies) lines.push('', quote(r.author.displayName, r.body))
    }
  }
  return lines.join('\n') + '\n'
}

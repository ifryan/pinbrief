import type { IncomingMessage } from 'node:http'
import type { WireComment } from 'pinbrief/export'
export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export function requireValue(
  value: unknown,
  status = 400,
  message = 'Invalid request',
): asserts value {
  if (!value) throw new HttpError(status, message)
}
export function object(v: unknown): Record<string, unknown> {
  requireValue(v && typeof v === 'object' && !Array.isArray(v))
  return v as Record<string, unknown>
}
export async function body(req: IncomingMessage) {
  requireValue(
    req.headers['content-type']?.split(';')[0] === 'application/json',
    415,
    'Expected JSON',
  )
  let bytes = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    bytes += chunk.length
    requireValue(bytes <= 512 * 1024, 413, 'Request too large')
    chunks.push(chunk)
  }
  let value: unknown
  try {
    value = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new HttpError(400, 'Invalid JSON')
  }
  return object(value)
}
export function string(v: unknown, max: number, empty = false): string {
  requireValue(typeof v === 'string' && v.length <= max && (empty || v.trim()))
  return v
}
export function id(v: unknown): string {
  requireValue(typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v))
  return v
}
export function route(v: unknown): string {
  const path = string(v, 4096)
  requireValue(
    /^\/(?!\/)[^?#\\\s]*$/.test(path) && new URL(path, 'https://example.org').pathname === path,
  )
  return path
}
function number(v: unknown, limit = 1e6) {
  requireValue(typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit)
  return v
}
function positive(v: unknown) {
  const n = number(v)
  requireValue(n > 0 && Number.isInteger(n))
  return n
}
function geometry(raw: unknown, type: WireComment['type']): WireComment['geom'] {
  if (type === 'note' || type === 'highlight') {
    requireValue(raw == null)
    return null
  }
  const g = object(raw)
  const kind = g.kind
  const selector = string(g.selector ?? '', 4095, true)
  if (type === 'block') {
    requireValue(kind === 'block' && selector)
    return { kind, selector }
  }
  if (type === 'pen') {
    requireValue(
      kind === 'pen' && Array.isArray(g.points) && g.points.length >= 2 && g.points.length <= 10000,
    )
    return {
      kind,
      selector,
      points: g.points.map((p) => {
        requireValue(Array.isArray(p) && p.length === 2)
        return [number(p[0]), number(p[1])]
      }),
    }
  }
  const x = number(g.x),
    y = number(g.y)
  if (type === 'pin') {
    requireValue(kind === 'pin')
    return { kind, selector, x, y }
  }
  requireValue(type === 'shape' && (kind === 'rect' || kind === 'circle'))
  const w = number(g.w),
    h = number(g.h)
  requireValue(w >= 0 && h >= 0)
  return { kind, selector, x, y, w, h }
}
export function commentInput(v: Record<string, unknown>, origin: string, identifier: string) {
  const page = route(v.page)
  let url: URL
  try {
    url = new URL(string(v.url, 8192))
  } catch {
    throw new HttpError(400, 'Invalid page URL')
  }
  requireValue(
    url.origin === origin &&
      url.pathname === page &&
      !url.username &&
      !url.password &&
      v.id === identifier &&
      v.visibility !== 'private',
  )
  const type = v.type as WireComment['type'],
    status = (v.status ?? 'open') as WireComment['status']
  requireValue(
    ['note', 'block', 'pin', 'shape', 'pen', 'highlight'].includes(type) &&
      ['open', 'in_progress', 'resolved', 'wont_fix'].includes(status),
  )
  let viewport = null,
    anchor = null
  if (v.viewport != null) {
    const p = object(v.viewport)
    const dpr = p.dpr === null ? null : number(p.dpr, 100)
    requireValue(dpr === null || dpr > 0)
    viewport = { width: positive(p.width), height: positive(p.height), dpr }
  }
  if (v.anchor != null) {
    const a = object(v.anchor)
    anchor = {
      exact: string(a.exact, 16384),
      prefix: string(a.prefix, 256, true),
      suffix: string(a.suffix, 256, true),
    }
  }
  requireValue(type !== 'highlight' || anchor)
  const color = string(v.color ?? '#226655', 9)
  requireValue(/^#(?:[a-f\d]{3}|[a-f\d]{6}|[a-f\d]{8})$/i.test(color))
  return {
    schema: 2 as const,
    id: identifier,
    page,
    url: origin + page,
    type,
    text: string(v.text, 5000, true),
    color,
    status,
    viewport,
    selector: v.selector == null ? null : string(v.selector, 4095),
    geom: geometry(v.geom, type),
    anchor,
    visibility: 'shared' as const,
  }
}

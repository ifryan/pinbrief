import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { normalizeExport, renderJSON, renderMarkdown, type WireComment } from 'pinbrief/export'
import { body, commentInput, HttpError, id, requireValue, route, string } from './input.ts'
import { Store, type Projects } from './store.ts'

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const credential = () => randomBytes(32).toString('base64url')
const minute = 60_000
type Identity = { id: string; name: string }
type Result = { status: number; value?: unknown }
function send(res: ServerResponse, { status, value }: Result) {
  res.statusCode = status
  if (value !== undefined) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(value))
  } else res.end()
}
function session(
  store: Store,
  pid: number,
  origin: string,
  data: Record<string, unknown>,
  now: number,
): Result {
  requireValue(Object.keys(data).length === 1)
  const accessCredential = credential()
  const expires = now + 15 * minute
  let renewalHandle: string, reviewer: Identity
  if ('displayName' in data) {
    reviewer = { id: randomUUID(), name: string(data.displayName, 80).trim() }
    renewalHandle = credential()
    store.run('INSERT INTO reviewers VALUES(?,?,?)', pid, reviewer.id, reviewer.name)
    store.run(
      'INSERT INTO sessions VALUES(?,?,?,?,?)',
      pid,
      reviewer.id,
      origin,
      digest(renewalHandle),
      now + 30 * 24 * 60 * minute,
    )
  } else {
    renewalHandle = string(data.renewalHandle, 128)
    const row = store.one(
      'SELECT u.id,u.name FROM sessions s JOIN reviewers u ON (u.project_id,u.id)=(s.project_id,s.reviewer_id) WHERE s.project_id=? AND s.origin=? AND s.renewal_digest=? AND s.renewal_until>?',
      pid,
      origin,
      digest(renewalHandle),
      now,
    )
    requireValue(row, 401, 'Session expired')
    reviewer = { id: String(row.id), name: String(row.name) }
  }
  store.run('DELETE FROM access_credentials WHERE expires<=?', now)
  store.run(
    'INSERT INTO access_credentials VALUES(?,?,?,?)',
    pid,
    digest(renewalHandle),
    digest(accessCredential),
    expires,
  )
  return {
    status: 200,
    value: {
      accessCredential,
      renewalHandle,
      expiresAt: new Date(expires).toISOString(),
      reviewer: { ...reviewer, role: 'reviewer' },
    },
  }
}
type Mutation = {
  method: string
  pid: number
  who: Identity
  origin: string
  cid: string
  resource?: string
  rid?: string
  key: string
  data: Record<string, unknown>
  now: number
}
function mutate(store: Store, m: Mutation): Result {
  const { method, pid, who, origin, cid, resource, rid, key, data } = m
  const operation = [method, cid, resource, rid].join('/')
  const cached = store.one(
    'SELECT * FROM idempotency_keys WHERE project_id=? AND reviewer_id=? AND key=?',
    pid,
    who.id,
    key,
  )
  if (cached) {
    requireValue(cached.operation === operation, 400, 'Key already used for another operation')
    return {
      status: Number(cached.status),
      value: cached.response === null ? undefined : JSON.parse(String(cached.response)),
    }
  }
  const row = store.one('SELECT * FROM comments WHERE project_id=? AND id=?', pid, cid)
  requireValue(!row?.deleted, 410, 'Thread deleted')
  const old: WireComment | undefined = row && JSON.parse(String(row.record))
  if (!old) requireValue(method === 'PUT' && !resource, 404, 'Thread missing')
  const at = new Date(Math.max(m.now, old ? Date.parse(old.updatedAt) + 1 : 0)).toISOString()
  let routeKey = old?.page
  const current = () => store.threads(pid, 'AND c.id=?', cid)[0]
  let result: Result,
    kind: string = ''
  if (!resource) {
    requireValue(!old || who.id === old.authorId, 403, 'Only the creator can change this thread')
    if (method === 'DELETE') {
      store.run('UPDATE comments SET deleted=1,record=NULL WHERE project_id=? AND id=?', pid, cid)
      store.run('DELETE FROM replies WHERE project_id=? AND comment_id=?', pid, cid)
      kind = 'deleted'
      result = { status: 204 }
    } else {
      requireValue(method === 'PUT', 405)
      const input = commentInput(data, origin, cid)
      if (old && data.updatedAt !== old.updatedAt)
        result = { status: 409, value: { comment: current() } }
      else {
        const closed = ['resolved', 'wont_fix'].includes(input.status)
        const c: WireComment = {
          ...(old ?? input),
          schema: 2,
          id: cid,
          text: input.text,
          status: input.status,
          color: input.color,
          author: who.name,
          authorId: who.id,
          createdAt: old?.createdAt ?? at,
          updatedAt: at,
          resolved: closed,
          resolvedAt: closed ? (old?.resolvedAt ?? at) : null,
          resolvedBy: closed ? who.id : null,
          replies: [],
          editedAt: old && input.text !== old.text ? at : (old?.editedAt ?? null),
          assignee: null,
          assignedAt: null,
        }
        routeKey = c.page
        store.run(
          'INSERT INTO comments(project_id,id,route,author_id,status,record) VALUES(?,?,?,?,?,?) ON CONFLICT(project_id,id) DO UPDATE SET status=excluded.status,record=excluded.record',
          pid,
          cid,
          c.page,
          who.id,
          c.status,
          JSON.stringify(c),
        )
        kind = !old ? 'created' : old.status !== c.status ? 'status' : 'edited'
        result = { status: 200, value: { comment: current() } }
      }
    }
  } else {
    requireValue(resource === 'replies' && old, 404)
    if (method === 'POST' && !rid) {
      const reply = id(data.id),
        text = string(data.text, 5000)
      const exists = store.one(
        'SELECT id FROM replies WHERE project_id=? AND comment_id=? AND id=?',
        pid,
        cid,
        reply,
      )
      if (!exists) {
        requireValue(
          Number(
            store.one(
              'SELECT count(*) AS n FROM replies WHERE project_id=? AND comment_id=?',
              pid,
              cid,
            )!.n,
          ) < 500,
          400,
          'Thread reply limit reached',
        )
        store.run('INSERT INTO replies VALUES(?,?,?,?,?,?)', pid, cid, reply, who.id, text, at)
        kind = 'replied'
      }
      result = { status: 200 }
    } else {
      requireValue(method === 'DELETE' && rid, 405)
      const r = store.one(
        'SELECT author_id FROM replies WHERE project_id=? AND comment_id=? AND id=?',
        pid,
        cid,
        id(rid),
      )
      requireValue(r, 404)
      requireValue(r.author_id === who.id, 403, 'Only the reply author may remove it')
      store.run('DELETE FROM replies WHERE project_id=? AND comment_id=? AND id=?', pid, cid, rid)
      kind = 'reply_deleted'
      result = { status: 204 }
    }
    if (kind) {
      old.updatedAt = at
      store.run(
        'UPDATE comments SET record=? WHERE project_id=? AND id=?',
        JSON.stringify(old),
        pid,
        cid,
      )
    }
    if (method === 'POST') result.value = { comment: current() }
  }
  if (kind) {
    store.run(
      'INSERT INTO activity(project_id,comment_id,kind,at,actor,actor_id,from_status,to_status) VALUES(?,?,?,?,?,?,?,?)',
      pid,
      cid,
      kind,
      at,
      who.name,
      who.id,
      kind === 'status' ? old!.status : null,
      kind === 'status' ? String(data.status) : null,
    )
    store.run(
      'INSERT INTO page_revisions VALUES(?,?,1) ON CONFLICT(project_id,route) DO UPDATE SET revision=revision+1',
      pid,
      routeKey!,
    )
  }
  store.run(
    'INSERT INTO idempotency_keys VALUES(?,?,?,?,?,?)',
    pid,
    who.id,
    key,
    operation,
    result.status,
    JSON.stringify(result.value) ?? null,
  )
  return result
}
export interface HubOptions {
  database: string
  projects: Projects
  widget: string
  clock?: () => number
  rate?: number
}
export function createHub(options: HubOptions) {
  const store = new Store(options.database, options.projects)
  const widget = readFileSync(options.widget)
  const clock = options.clock ?? Date.now
  let windowStart = clock()
  const counters = new Map<string, number>()
  function limit(res: ServerResponse, pid: number, source: string, group: string) {
    if (clock() - windowStart >= minute) {
      windowStart = clock()
      counters.clear()
    }
    const perSource = options.rate ?? { sessions: 60, export: 60, writes: 240 }[group] ?? 60
    for (const [key, max] of [
      [pid + ':' + group, perSource * 20],
      [pid + ':' + group + ':' + source, perSource],
    ] as const) {
      if ((counters.get(key) ?? 0) >= max) {
        res.setHeader(
          'Retry-After',
          Math.max(1, Math.ceil((windowStart + minute - clock()) / 1000)),
        )
        throw new HttpError(429, 'Too many requests')
      }
      counters.set(key, (counters.get(key) ?? 0) + 1)
    }
  }
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost'),
        p = url.pathname,
        method = req.method ?? ''
      if (method === 'GET' && p === '/healthz')
        return send(res, { status: 200, value: { ok: true } })
      if (method === 'GET' && p === '/widget.js') {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        res.end(widget)
        return
      }
      res.setHeader('Vary', 'Origin')
      res.setHeader('Cache-Control', 'no-store')
      const routeMatch = /^\/(api\/projects|v1\/annotate\/reviews)\/([a-z0-9-]+)\/(.+)$/.exec(p)
      requireValue(routeMatch, 404)
      const [, namespace, slug, tail] = routeMatch,
        origin = req.headers.origin
      requireValue(typeof origin === 'string', 403, 'Origin required')
      const project = store.one(
        'SELECT p.id FROM projects p JOIN project_origins o ON p.id=o.project_id WHERE p.slug=? AND o.origin=?',
        slug,
        origin,
      )
      requireValue(project, 403, 'Origin not allowed')
      const pid = Number(project.id)
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Expose-Headers', 'ETag, Retry-After, Content-Disposition')
      if (method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, Idempotency-Key, If-None-Match',
        )
        return send(res, { status: 204 })
      }
      const source = req.socket.remoteAddress ?? ''
      if (namespace === 'api/projects' && tail === 'sessions') {
        requireValue(method === 'POST', 405)
        limit(res, pid, source, 'sessions')
        const data = await body(req)
        return send(
          res,
          store.transaction(() => session(store, pid, origin, data, clock())),
        )
      }
      const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '')
      requireValue(bearer, 401, 'Session required')
      const reviewer = store.one(
        'SELECT u.id,u.name FROM access_credentials a JOIN sessions s USING(project_id,renewal_digest) JOIN reviewers u ON (u.project_id,u.id)=(s.project_id,s.reviewer_id) WHERE a.project_id=? AND s.origin=? AND a.digest=? AND a.expires>?',
        pid,
        origin,
        digest(bearer[1]),
        clock(),
      )
      requireValue(reviewer, 401, 'Session expired')
      if (namespace === 'api/projects') {
        requireValue(tail === 'export' && method === 'GET', 404)
        limit(res, pid, source, 'export')
        const format = url.searchParams.get('format') ?? 'md',
          status = url.searchParams.get('status') ?? 'all'
        requireValue(
          (format === 'md' || format === 'json') &&
            (status === 'open' || status === 'all') &&
            [...url.searchParams.keys()].every(
              (k) => ['format', 'status'].includes(k) && url.searchParams.getAll(k).length === 1,
            ),
        )
        const rows = store.transaction(
          () =>
            store.threads(pid, status === 'open' ? "AND c.status IN ('open','in_progress')" : ''),
          false,
        )
        const snapshot = normalizeExport(
          {
            project: slug,
            scope: 'shared',
            statusFilter: status,
            exportedAt: new Date(clock()).toISOString(),
          },
          rows,
        )
        res.setHeader(
          'Content-Type',
          format === 'md' ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8',
        )
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="pinbrief-' +
            slug +
            '-' +
            snapshot.exportedAt.slice(0, 10) +
            '.' +
            format +
            '"',
        )
        res.end(format === 'md' ? renderMarkdown(snapshot) : renderJSON(snapshot))
        return
      }
      const [name, cid, resource, rid, ...extra] = tail.split('/')
      requireValue(name === 'comments' && !extra.length, 404)
      if (cid === undefined) {
        requireValue(method === 'GET', 405)
        const page = route(url.searchParams.get('page'))
        const result = store.transaction(() => {
          const rev =
            store.one(
              'SELECT revision FROM page_revisions WHERE project_id=? AND route=?',
              pid,
              page,
            )?.revision ?? 0
          const etag = '"' + digest(JSON.stringify([pid, page, String(rev)])).slice(0, 24) + '"'
          res.setHeader('ETag', etag)
          return req.headers['if-none-match'] === etag
            ? { status: 304 }
            : { status: 200, value: { comments: store.threads(pid, 'AND c.route=?', page) } }
        }, false)
        return send(res, result)
      }
      id(cid)
      if (resource === 'activity' && !rid && method === 'GET') {
        requireValue(
          store.one('SELECT id FROM comments WHERE project_id=? AND id=? AND deleted=0', pid, cid),
          404,
        )
        return send(res, {
          status: 200,
          value: {
            events: store
              .all(
                'SELECT kind,at,actor,actor_id,from_status,to_status FROM activity WHERE project_id=? AND comment_id=? ORDER BY seq',
                pid,
                cid,
              )
              .map((r) => ({
                kind: r.kind,
                at: r.at,
                by: { id: r.actor_id, name: r.actor },
                from: r.from_status,
                to: r.to_status,
              })),
          },
        })
      }
      requireValue(
        (!resource && (method === 'PUT' || method === 'DELETE')) ||
          (resource === 'replies' && (rid ? method === 'DELETE' : method === 'POST')),
        405,
      )
      limit(res, pid, source, 'writes')
      const key = req.headers['idempotency-key']
      requireValue(
        typeof key === 'string' || resource === 'replies',
        400,
        'Idempotency-Key required',
      )
      const data = method === 'DELETE' ? {} : await body(req)
      return send(
        res,
        store.transaction(() =>
          mutate(store, {
            method,
            pid,
            who: { id: String(reviewer.id), name: String(reviewer.name) },
            origin,
            cid,
            resource,
            rid,
            key: key ? id(key) : randomUUID(),
            data,
            now: clock(),
          }),
        ),
      )
    } catch (error) {
      const e = error instanceof HttpError ? error : new HttpError(500, 'Request failed')
      send(res, { status: e.status, value: { error: e.message } })
    }
  })
  server.on('close', () => store.db.close())
  return server
}

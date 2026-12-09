import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import type { WireComment } from 'pinbrief/export'
export type Projects = Record<string, { origins: string[] }>
export class Store {
  db: DatabaseSync
  constructor(path: string, projects: Projects) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000')
    this.transaction(() => {
      const version = this.one('PRAGMA user_version')!.user_version
      if (version === 0)
        this.db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
      else if (version !== 1) throw Error('Unsupported database version')
      this.run('DELETE FROM project_origins')
      for (const [slug, { origins }] of Object.entries(projects)) {
        if (
          !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
          slug.length > 64 ||
          !Array.isArray(origins) ||
          !origins.length
        )
          throw Error('Invalid project configuration')
        this.run('INSERT INTO projects(slug) VALUES(?) ON CONFLICT DO NOTHING', slug)
        for (const origin of origins) {
          const u = new URL(origin)
          if (!['http:', 'https:'].includes(u.protocol) || origin !== u.origin)
            throw Error('Expected an exact HTTP(S) origin')
          this.run(
            'INSERT INTO project_origins SELECT id,? FROM projects WHERE slug=?',
            origin,
            slug,
          )
        }
      }
    })
  }
  run(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).run(...params)
  }
  one(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).get(...params)
  }
  all(sql: string, ...params: SQLInputValue[]) {
    return this.db.prepare(sql).all(...params)
  }
  transaction<T>(work: () => T, write = true): T {
    this.db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  // Each page or whole-project snapshot uses two batched reads in the caller's transaction.
  threads(pid: number, where: string, ...params: SQLInputValue[]): WireComment[] {
    const filter = ' FROM comments c WHERE c.project_id=? AND c.deleted=0 ' + where
    const rows = this.all('SELECT c.record' + filter, pid, ...params)
    const records = new Map<string, WireComment>()
    for (const row of rows) {
      const c: WireComment = JSON.parse(String(row.record))
      records.set(c.id, c)
    }
    if (!records.size) return []
    const replies = this.all(
      'SELECT r.*,u.name FROM replies r JOIN reviewers u ON (u.project_id,u.id)=(r.project_id,r.author_id) WHERE r.project_id=? AND r.comment_id IN (SELECT c.id' +
        filter +
        ') ORDER BY r.created_at,r.id',
      pid,
      pid,
      ...params,
    )
    for (const r of replies)
      records
        .get(String(r.comment_id))!
        .replies.push({
          id: String(r.id),
          author: String(r.name),
          authorId: String(r.author_id),
          text: String(r.body),
          createdAt: String(r.created_at),
          editedAt: null,
        })
    return [...records.values()]
  }
}

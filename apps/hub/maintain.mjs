import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
const [action, slug] = process.argv.slice(2)
if (!['remove', 'revoke'].includes(action) || !slug)
  throw Error('Usage: node maintain.mjs revoke|remove <project>')
if (
  action === 'remove' &&
  Object.hasOwn(JSON.parse(readFileSync(process.env.PROJECTS_CONFIG, 'utf8')).projects, slug)
)
  throw Error('Disable the project in the configuration and restart the Hub before removing it')
const db = new DatabaseSync(resolve(process.env.DATA_DIR ?? '.data', 'pinbrief.sqlite'))
try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE')
  const project = db.prepare('SELECT id FROM projects WHERE slug=?').get(slug)
  if (!project) throw Error('Project not found')
  if (
    action === 'remove' &&
    db.prepare('SELECT 1 FROM project_origins WHERE project_id=?').get(project.id)
  )
    throw Error('Restart with the project disabled first')
  const sql =
    action === 'remove'
      ? 'DELETE FROM projects WHERE id=?'
      : 'DELETE FROM sessions WHERE project_id=?'
  db.prepare(sql).run(project.id)
  db.exec('COMMIT')
  console.log(action === 'remove' ? 'Project removed' : 'Project sessions revoked')
} finally {
  db.close()
}

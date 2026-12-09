import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHub } from './service.ts'
const root = fileURLToPath(new URL('../../', import.meta.url))
const dir = resolve(process.env.DATA_DIR ?? resolve(root, '.data'))
mkdirSync(dir, { recursive: true })
const hub = createHub({
  database: resolve(dir, 'pinbrief.sqlite'),
  projects: JSON.parse(
    readFileSync(process.env.PROJECTS_CONFIG ?? resolve(root, 'docker/projects.json'), 'utf8'),
  ).projects,
  widget: process.env.WIDGET_BUNDLE_PATH ?? resolve(root, 'packages/widget/dist/widget.js'),
})
const port = Number(process.env.PORT ?? 4317)
hub.listen(port, () => console.log('PinBrief Hub listening on port ' + port))
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => hub.close())

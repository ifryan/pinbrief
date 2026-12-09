import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createSite } from './site.mjs'
const port = Number(process.env.PORT ?? 4317)
const site = createSite('http://localhost:' + port)
const hub = spawn(
  process.execPath,
  [fileURLToPath(new URL('../../apps/hub/server.mjs', import.meta.url))],
  { stdio: 'inherit' },
)
const close = () => {
  site.close()
  hub.kill('SIGTERM')
}
hub.once('exit', (code) => {
  site.close()
  process.exitCode ||= code ?? 0
})
site.on('error', (error) => {
  console.error(error.message)
  close()
  process.exitCode = 1
})
site.listen(4318, () =>
  console.log(
    'Preview: http://localhost:4318/   Local: http://localhost:4318/local   Hub: http://localhost:' +
      port,
  ),
)
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, close)

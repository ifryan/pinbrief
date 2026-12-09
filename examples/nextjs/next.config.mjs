import path from 'node:path'
import { writeFileSync, mkdirSync } from 'node:fs'
const preview = process.env.PINBRIEF_RELEASE_TARGET === 'preview'
const entry = path.resolve(preview ? 'review.preview.tsx' : 'review.noop.tsx')
export default {
  devIndicators: false,
  webpack(config, { isServer, nextRuntime }) {
    config.resolve.alias['@site/review'] = entry
    if (process.env.RELEASE_AUDIT_DIR)
      config.plugins.push({
        apply(compiler) {
          compiler.hooks.done.tap('ModuleInventory', (stats) => {
            const report = stats.toJson({
              all: false,
              modules: true,
              nestedModules: true,
              ids: true,
            })
            mkdirSync(process.env.RELEASE_AUDIT_DIR, { recursive: true })
            writeFileSync(
              path.join(
                process.env.RELEASE_AUDIT_DIR,
                isServer ? (nextRuntime ?? 'server') + '.json' : 'client.json',
              ),
              JSON.stringify(report.modules),
            )
          })
        },
      })
    return config
  },
}

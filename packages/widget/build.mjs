import { readFile, writeFile, copyFile, mkdir, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import standalone from 'ajv/dist/standalone/index.js'

await rm('dist', { recursive: true, force: true })
const schema = JSON.parse(await readFile('schema/pinbrief-export-v1.schema.json', 'utf8'))
const ajv = new Ajv2020({ code: { source: true } })
addFormats(ajv)
await mkdir('src/generated', { recursive: true })
await writeFile('src/generated/validate.cjs', standalone(ajv, ajv.compile(schema)))
const notice = await readFile('../../THIRD_PARTY_NOTICES.md', 'utf8')
const licenses = [...notice.matchAll(/```text\n([\s\S]*?)```/g)]
  .map((match) => match[1].trim())
  .join('\n\n')
const shared = {
  bundle: true,
  target: 'es2022',
  minify: true,
  banner: { js: '/*! ' + licenses + ' */' },
}
await build({
  ...shared,
  entryPoints: ['src/index.ts', 'src/export.ts'],
  outdir: 'dist',
  format: 'esm',
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
})
await build({
  ...shared,
  entryPoints: ['src/standalone.ts'],
  outfile: 'dist/widget.js',
  format: 'iife',
})
await copyFile('../../THIRD_PARTY_NOTICES.md', 'dist/THIRD_PARTY_NOTICES.md')
await copyFile('../../LICENSE', 'dist/LICENSE')
execFileSync('tsc', [], { stdio: 'inherit' })

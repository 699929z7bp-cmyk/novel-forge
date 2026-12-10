import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..', '..')
const outdir = await mkdtemp(path.join(tmpdir(), 'novel-forge-bench-'))

await build({
  entryPoints: [path.join(root, 'scripts', 'bench', 'bench.entry.ts')],
  outdir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: 'inline',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
})

const out = path.join(outdir, 'bench.entry.mjs')
const code = await new Promise((res) => {
  const ch = spawn(process.execPath, [out], { stdio: 'inherit' })
  ch.on('exit', res)
})
await rm(outdir, { recursive: true, force: true })
process.exit(code ?? 0)
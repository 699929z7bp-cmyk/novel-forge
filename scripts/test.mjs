/**
 * 跑测试：esbuild 先把 tests/*.test.ts 连同 src 一起打成 ESM，再交给 node --test。
 * 走打包而不是 ts-node，是因为 src 里的 import 是省略扩展名的，Node 原生 ESM 解析不了。
 */
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const testsDir = path.join(root, 'tests')
const outdir = await mkdtemp(path.join(tmpdir(), 'novel-forge-test-'))

const files = (await readdir(testsDir)).filter((f) => f.endsWith('.test.ts'))
if (!files.length) {
  console.error('tests/ 里没有 *.test.ts')
  process.exit(1)
}

await build({
  entryPoints: files.map((f) => path.join(testsDir, f)),
  outdir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: 'inline',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
})

// node --test 不会自己展开目录，得把打出来的文件一个个点出来
const built = files.map((f) => path.join(outdir, f.replace(/[.]ts$/, '.mjs')))
const child = spawn(process.execPath, ['--test', ...built], { stdio: 'inherit' })
const code = await new Promise((resolve) => child.on('exit', resolve))
await rm(outdir, { recursive: true, force: true })
process.exit(code ?? 1)
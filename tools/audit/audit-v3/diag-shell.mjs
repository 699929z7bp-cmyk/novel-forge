import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'

const r = await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  write: false,
  metafile: true,
  splitting: true,
  outdir: 'out',
  platform: 'browser',
  format: 'esm',
  target: 'es2020',
  minify: true,
  jsx: 'automatic',
  define: { __BUILD_ID__: '"x"', __BUILD_TIME__: '"x"' },
  loader: { '.css': 'empty' },
  logLevel: 'error',
})

// 首屏 = 入口 chunk（含它静态 import 的所有东西，动态 import 的会被拆出去）
const entries = Object.entries(r.metafile.outputs)
const entry = entries.find(([k, v]) => v.entryPoint)
const rows = Object.entries(entry[1].inputs)
  .map(([f, v]) => ({ f: f.replace(/^src\//, 'src/'), kb: +(v.bytesInOutput / 1024).toFixed(1) }))
  .sort((a, b) => b.kb - a.kb)

const byGroup = {}
for (const { f, kb } of rows) {
  let g = 'app'
  const m = f.match(/node_modules\/(.+?)\//)
  if (m) g = 'npm:' + (m[1].startsWith('@') ? m[1].split('/').slice(0, 2).join('/') : m[1])
  byGroup[g] = +( (byGroup[g] || 0) + kb ).toFixed(1)
}

writeFileSync('tools/audit/audit-v3/shell-composition.json', JSON.stringify({
  entryChunkKB: +(entry[1].bytes / 1024).toFixed(1),
  totalChunks: entries.length,
  byGroup: Object.entries(byGroup).sort((a, b) => b[1] - a[1]),
  topFiles: rows.slice(0, 20),
}, null, 2))
console.log(JSON.stringify({
  entryChunkKB: +(entry[1].bytes / 1024).toFixed(1),
  byGroup: Object.entries(byGroup).sort((a, b) => b[1] - a[1]).slice(0, 10),
  topFiles: rows.slice(0, 12),
}, null, 2))

import { build } from 'esbuild'

const r = await build({
  entryPoints: ['src/main.tsx'], bundle: true, write: false, metafile: true,
  splitting: true, outdir: 'out', platform: 'browser', format: 'esm',
  target: 'es2020', minify: true, jsx: 'automatic',
  define: { __BUILD_ID__: '"x"', __BUILD_TIME__: '"x"' }, loader: { '.css': 'empty' }, logLevel: 'error',
})

for (const [name, out] of Object.entries(r.metafile.outputs)) {
  const hasShell = Object.keys(out.inputs).some((f) => f.endsWith('components/Layout.tsx'))
  if (!hasShell) continue
  const rows = Object.entries(out.inputs).map(([f, v]) => ({ f: f.replace(/^src\//, ''), kb: +(v.bytesInOutput / 1024).toFixed(1) }))
  const groups = {}
  for (const { f, kb } of rows) {
    let g = 'app'
    const m = f.match(/node_modules\/(.+?)\//)
    if (m) g = 'npm:' + (m[1].startsWith('@') ? m[1].split('/').slice(0, 2).join('/') : m[1])
    groups[g] = +((groups[g] || 0) + kb).toFixed(1)
  }
  console.log(JSON.stringify({
    chunk: name, kb: +(out.bytes / 1024).toFixed(1),
    groups: Object.entries(groups).sort((a, b) => b[1] - a[1]),
    top: rows.sort((a, b) => b.kb - a.kb).slice(0, 14),
  }, null, 2))
}

import { build } from 'esbuild'
import path from 'node:path'
await build({ entryPoints: [path.join(import.meta.dirname, 'sync-real.ts')], outfile: path.join(import.meta.dirname, 'sync-real.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'error' })
console.log('bundled')

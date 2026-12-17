/**
 * 生成 src/lib/licenses.ts：只列**直接依赖**（运行时 + 构建），许可证字段直接读
 * node_modules/<pkg>/package.json，不手写——手写迟早和真实依赖对不上。
 *
 * 跑法：node scripts/gen-licenses.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))

const pick = (section) => Object.keys(pkg[section] ?? {})
const runtime = pick('dependencies')
const build = pick('devDependencies')

/** 读一个包的真实版本与许可证；读不到就写 unknown，不猜 */
const read = (name) => {
  try {
    const p = JSON.parse(readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8'))
    const lic = typeof p.license === 'string' ? p.license : p.license?.type ?? p.licenses?.[0]?.type ?? 'UNKNOWN'
    return { name, version: String(p.version ?? ''), license: String(lic) }
  } catch {
    return { name, version: '', license: 'UNKNOWN' }
  }
}

const rows = [
  ...runtime.map((n) => ({ ...read(n), kind: 'runtime' })),
  ...build.map((n) => ({ ...read(n), kind: 'build' })),
].sort((a, b) => (a.name < b.name ? -1 : 1))

const body = `/**
 * 本文件由 scripts/gen-licenses.mjs 生成，别手改（改了下次生成会被覆盖）。
 * 只列直接依赖，传递依赖的许可证在各包自己的 node_modules/<pkg>/LICENSE 里。
 * 商业化前请把这些许可证逐条过一遍：MIT / Apache-2.0 需要保留版权声明，
 * GPL / AGPL 类会传染到整份分发物。
 */

export interface DependencyLicense {
  name: string
  version: string
  license: string
  kind: 'runtime' | 'build'
}

export const DEPENDENCY_LICENSES: DependencyLicense[] = ${JSON.stringify(rows, null, 2)}
`

writeFileSync(path.join(root, 'src', 'lib', 'licenses.ts'), body, 'utf8')
console.log(`wrote src/lib/licenses.ts (${rows.length} packages)`)

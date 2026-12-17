import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { GROUP_EXTRAS, SHORTCUTS, STAGES } from '../src/lib/stages'

/** 圈号 ①..⑧ 的真实码点顺序，别靠字符串比大小 */
const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨']

test('主线八步编号连续：① 到 ⑧，不跳号', () => {
  assert.equal(STAGES.length, 8)
  assert.deepEqual(
    STAGES.map((s) => s.n),
    CIRCLED.slice(0, 8),
  )
})

test('主线每一步都有唯一路由，不重不漏', () => {
  const routes = STAGES.map((s) => s.to)
  assert.equal(new Set(routes).size, routes.length)
  for (const r of routes) assert.match(r, /^\//)
})

test('市场调研是可选入口：编号不占主线、名字写明「可选」', () => {
  const verify = GROUP_EXTRAS['/verify']
  assert.ok(verify)
  assert.equal(CIRCLED.includes(verify.n), false)
  assert.match(verify.label, /可选/)
})

test('侧栏附加入口不偷用主线编号', () => {
  for (const [to, item] of Object.entries(GROUP_EXTRAS)) {
    if (!CIRCLED.includes(item.n)) continue
    assert.fail(`${to} 用了主线编号 ${item.n}`)
  }
})

/** 不套 Layout、或只做重定向的页面，本来就不该有面包屑标题 */
const NO_SHELL = new Set(['login', 'privacy', 'terms', '*', 'sync', 's/:token'])

test('每条挂在 Layout 里的路由都能解析出中文名（漏了会兜底成「总览」）', () => {
  const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')
  const paths = [...app.matchAll(/<Route path="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((p) => !NO_SHELL.has(p))

  assert.ok(paths.includes('settings'), 'App.tsx 里应存在 settings 路由')

  const known = new Set([
    ...STAGES.map((s) => s.to),
    ...SHORTCUTS.map((s) => s.to),
    ...Object.keys(GROUP_EXTRAS),
  ])
  for (const p of paths) {
    // 动态段（如 detail/:id）只比第一段
    const to = '/' + p.split('/')[0]
    assert.ok(known.has(to), `路由 /${p} 不在 STAGES / SHORTCUTS / GROUP_EXTRAS 里，面包屑会显示错`)
  }
})

test('偏好设置页的标题就叫「偏好设置」，不叫「总览」', () => {
  assert.equal(GROUP_EXTRAS['/settings']?.label, '偏好设置')
})

import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { GROUP_EXTRAS, STAGES } from '../src/lib/stages'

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

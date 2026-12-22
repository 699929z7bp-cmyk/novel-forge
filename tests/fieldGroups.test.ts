import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { charFields } from '../src/lib/charFields'

/**
 * 人物档案字段分组（B9，C-P1-6）。
 * 14 项平铺在 868px 的卡里，作者看不出「先填哪三项」；分组之后要有明确的第一组 = 三件套。
 */

const groups = () => {
  const out: { key: string; fields: typeof charFields }[] = []
  for (const f of charFields) {
    const key = f.group ?? ''
    const hit = out.find((g) => g.key === key)
    if (hit) hit.fields.push(f)
    else out.push({ key, fields: [f] })
  }
  return out
}

test('每个字段都归组，且正好 5 个小节、每组都不空', () => {
  const g = groups()
  assert.equal(g.length, 5)
  assert.equal(
    g.every((x) => x.key !== '' && x.fields.length > 0),
    true,
  )
  assert.equal(g.reduce((n, x) => n + x.fields.length, 0), charFields.length)
})

test('三件套是第一组，且三项都标了必填', () => {
  const first = groups()[0]
  assert.match(first.key, /三件套/)
  const keys = first.fields.map((f) => f.key)
  assert.deepEqual(keys.sort(), ['obstacle', 'relationCurve', 'want'])
  assert.equal(
    first.fields.every((f) => f.required === true),
    true,
  )
})

test('除三件套外没有别的必填项（其余是可留白的小传）', () => {
  const required = charFields.filter((f) => f.required).map((f) => f.key)
  assert.deepEqual(required.sort(), ['obstacle', 'relationCurve', 'want'])
})

test('分组内字段连续：同名组不会被打断成两段（折起来才不会漏字段）', () => {
  const seen = new Set<string>()
  let last = ''
  for (const f of charFields) {
    const key = f.group ?? ''
    if (key !== last) {
      // 换了组就不能是回到过的组
      assert.equal(seen.has(key), false, `组「${key}」被打断`)
      seen.add(key)
      last = key
    }
  }
})

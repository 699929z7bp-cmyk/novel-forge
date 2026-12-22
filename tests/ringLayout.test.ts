import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { ellipsePerimeter, nameUnits, nodeRadius, ringAngles, ringRadius } from '../src/lib/graphLabel'

/**
 * 环上摆 30 个人（B8）。
 * 圆点为了放名字被放大之后，等角度的老摆法在椭圆两端直接叠在一起 —— 截图能看见三个圆压成一团。
 */

test('ellipsePerimeter：正圆退回 2πr（误差 < 0.1%）', () => {
  const p = ellipsePerimeter(100, 100)
  assert.ok(Math.abs(p - 2 * Math.PI * 100) < 0.5, String(p))
})

test('ringRadius：周长不够时把圆压回来，够就按名字要的尺寸', () => {
  const want = nodeRadius(30, 4) // 23.6
  const tight = ringRadius(412, 121, 30, want)
  assert.ok(tight <= want, `${tight} 不该超过想要的 ${want}`)
  const roomy = ringRadius(600, 500, 6, want)
  assert.equal(roomy, want, '地方够就照名字给的尺寸')
})

test('ringAngles：每个节点分到的弧长几乎相等（两端不再挤）', () => {
  const [rx, ry] = [412, 121]
  const angles = ringAngles(rx, ry, 30)
  assert.equal(angles.length, 30)
  const pts = angles.map((a) => ({ x: rx * Math.cos(a), y: ry * Math.sin(a) }))
  const gaps: number[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    gaps.push(Math.hypot(a.x - b.x, a.y - b.y))
  }
  const min = Math.min(...gaps)
  const max = Math.max(...gaps)
  // 按弧长等分之后弦长仍会差一点：椭圆两端曲率大，弦比弧短（实测 54.9 vs 60.1）。
  // 这里守的是「不再是把 30 个点按角度挤成两头一坨」，真正的不重叠由下一条用例守。
  assert.ok(max - min < 6, `相邻间距应该均匀：min ${min.toFixed(2)} / max ${max.toFixed(2)}`)
})

test('ringAngles：30 个点互不重叠（间距 ≥ 2r）', () => {
  const [rx, ry] = [412, 121]
  const r = ringRadius(rx, ry, 30, nodeRadius(30, 4))
  const pts = ringAngles(rx, ry, 30).map((a) => ({ x: rx * Math.cos(a), y: ry * Math.sin(a) }))
  let worst = Infinity
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) {
      worst = Math.min(worst, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y))
    }
  assert.ok(worst >= 2 * r, `最近的两个点隔 ${worst.toFixed(1)}，圆直径 ${(2 * r).toFixed(1)}`)
})

test('ringAngles：从正上方开始，顺时针绕一圈', () => {
  const angles = ringAngles(100, 100, 4)
  assert.ok(Math.abs(angles[0] - -Math.PI / 2) < 0.02, String(angles[0]))
  assert.ok(angles[1] > angles[0] && angles[3] < angles[0] + 2 * Math.PI)
})

test('ringAngles：极端数量也不炸', () => {
  assert.deepEqual(ringAngles(100, 100, 0), [])
  assert.equal(ringAngles(100, 100, 1).length, 1)
  assert.equal(ringAngles(100, 100, 120).length, 120)
})

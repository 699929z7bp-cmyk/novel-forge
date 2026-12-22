import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REL_PAGE,
  WINDOW_INIT,
  WINDOW_STEP,
  nextShown,
  pageLabel,
  remaining,
  windowLabel,
} from '../src/lib/listWindow'

/**
 * 长列表窗口化口径（B6，C-P0-6）。
 * 这些数字同时出现在三处：DOM 里挂多少张、尾部的「已显示 N / M」、「再显示 K 张」的 K。
 * 三处只要有一处算错，用户看到的就是「显示 40 / 60，再显示 20 张，点了之后还是 40 张」。
 */

test('常量：列表 40 起、40 一屏；关系 10 一条', () => {
  assert.equal(WINDOW_INIT, 40)
  assert.equal(WINDOW_STEP, 40)
  assert.equal(REL_PAGE, 10)
})

test('nextShown：不越过总数', () => {
  assert.equal(nextShown(40, 60), 60, '40 + 40 撞到 60 就停在 60')
  assert.equal(nextShown(40, 100), 80)
  assert.equal(nextShown(0, 3), 3, '总数比一屏小：一次就全挂上（3 张）')
  assert.equal(nextShown(0, 3, 10), 3)
})

test('nextShown：已经到底就原地不动（不会越滚越大）', () => {
  assert.equal(nextShown(60, 60), 60)
  assert.equal(nextShown(60, 60), 60)
  assert.equal(nextShown(5, 0), 0, '一条都没有时是 0，不是 step')
})

test('nextShown：关系区的 10 条步长', () => {
  assert.equal(nextShown(10, 20, REL_PAGE), 20)
  assert.equal(nextShown(10, 25, REL_PAGE), 20)
  assert.equal(nextShown(20, 25, REL_PAGE), 25)
})

test('remaining：尾部按钮上的 K', () => {
  assert.equal(remaining(40, 60), 20, '「已显示 40 / 60」下面写「再显示 20 张」')
  assert.equal(remaining(0, 8), 8)
  assert.equal(remaining(60, 60), 0)
  assert.equal(remaining(10, 3), 0, '算多了也不能是负数')
})

test('windowLabel：一屏装得下就写全量，不写「已显示 30 / 30」以外的花样', () => {
  assert.equal(windowLabel(40, 60), '已显示 40 / 60')
  assert.equal(windowLabel(30, 30), '已显示 30 / 30')
  assert.equal(windowLabel(80, 60), '已显示 60 / 60', 'shown 大于总数时按总数写')
  assert.equal(windowLabel(0, 0), '已显示 0 / 0')
})

test('pageLabel：关系区的中文口径（共 N 条，不是 / N）', () => {
  assert.equal(pageLabel(10, 20), '显示 10 / 共 20 条')
  assert.equal(pageLabel(10, 10), '显示 10 / 共 10 条')
  assert.equal(pageLabel(20, 20), '显示 20 / 共 20 条')
})

test('负数与小数：不让 UI 出现「已显示 -1 / 60」', () => {
  assert.equal(remaining(-5, 60), 60)
  assert.equal(windowLabel(-5, 60), '已显示 0 / 60')
  assert.equal(nextShown(-5, 60), 40, '从负数起追加也要落到一屏')
})

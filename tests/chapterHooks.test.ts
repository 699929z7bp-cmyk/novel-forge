import './support'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const src = readFileSync(path.join(root, 'src', 'pages', 'ChapterPlanPage.tsx'), 'utf8')
const lines = src.split(/\r?\n/)

/**
 * React #310（渲染的 hook 数量不一致）在细纲页已经真实崩过两次：
 *  1) 12-17：alarmGroups / flush 的 hook 落在早退之后；
 *  2) 12-18：P2-6 卷分段刻度 volumeSegments 的 useMemo 又落在早退之后，
 *     1000 章压测首屏 chapters 还是 undefined 时走早退、数据就绪后又多一个 hook，整页崩。
 * 这条守卫把「早退之后不许再有 hook」钉死在源码层，改回去立即红，不必等真机崩。
 */
test('细纲页：早退分支之后不得出现任何 hook 调用', () => {
  // 唯一允许的早退：数据没就绪时的骨架屏，形如 `if (...) return <PageSkeleton .../>`
  const early = lines.findIndex((l) => /^\s*if\s*\([^)]*\)\s*return\s*<PageSkeleton\b/.test(l))
  assert.ok(early >= 0, '没找到细纲页的数据早退分支，测试锚点失效')

  const HOOK = /\buse(State|Memo|Effect|Ref|Callback|LiveQuery|Navigate|Reducer|Context|Id|ImperativeHandle|LayoutEffect|DeferredValue|Transition|SyncExternalStore)\s*\(/
  const offenders: number[] = []
  // 从早退之后一路扫到文件末尾；组件内 helper 若有 hook 也一律不许（helpers 不是组件）
  for (let i = early + 1; i < lines.length; i++) {
    const line = lines[i]
    if (HOOK.test(line)) offenders.push(i + 1)
  }
  // 注释里提到的 hook 名不算：去掉 // 之后的部分再判一次
  const real = offenders.filter((n) => {
    const codeOnly = lines[n - 1].replace(/\/\/.*$/, '')
    return HOOK.test(codeOnly)
  })
  assert.deepEqual(real, [], `早退分支（第 ${early + 1} 行）之后还有 hook 调用：第 ${real.join(', ')} 行 —— 会把 hooks 数量搞不一致，触发 React #310 整页崩`)
})

test('细纲页：volumeSegments 的 useMemo 在早退之前定义', () => {
  const early = lines.findIndex((l) => /^\s*if\s*\([^)]*\)\s*return\s*<PageSkeleton\b/.test(l))
  const vs = lines.findIndex((l) => /const\s+volumeSegments\s*=\s*useMemo\s*\(/.test(l))
  assert.ok(vs >= 0, '没找到 volumeSegments 定义')
  assert.ok(vs < early, `volumeSegments（第 ${vs + 1} 行）必须在早退（第 ${early + 1} 行）之前定义`)
})

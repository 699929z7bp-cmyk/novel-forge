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

/**
 * 关页兜底曾在首屏骨架态注册 flusher，闭包里直接引用早退之后才定义的 writeRow：
 * 那轮渲染 writeRow 还在 TDZ，flush 先把 pending 删空再抛错，异常被 flushAllWrites 吞掉 ——
 * 最后一格改动静默丢失。这条守卫钉死「flusher 只经 ref 调最新函数」。
 */
/**
 * 批量粘贴的「导入」按钮曾写 disabled={importing || previewRows.length === 0}，
 * 而 importing 正是弹窗开关（弹窗在 importing && 下渲染）——打开弹窗 = 导入键永远禁用，
 * 整个导入功能从界面上点不动，真机才发现。写库忙碌必须用独立状态，不能复用弹窗开关。
 */
test('细纲页：导入键的禁用条件不得复用弹窗开关 importing', () => {
  const btn = lines.findIndex((l) => /onClick=\{runImport\}/.test(l))
  assert.ok(btn >= 0, '没找到导入按钮，测试锚点失效')
  const disabled = lines.slice(btn, btn + 3).find((l) => /disabled=/.test(l))
  assert.ok(disabled, '导入按钮缺 disabled 条件')
  assert.ok(!/\bimporting\b/.test(disabled), `导入键禁用条件复用了弹窗开关 importing：${disabled.trim()} —— 打开弹窗就把自己锁死`)
  assert.ok(/\bimportBusy\b/.test(disabled), '导入键应只用独立的写库忙碌状态 importBusy')
})

test('细纲页：兜底落盘只走 writeRowRef，不直接引用早退之后才定义的 writeRow', () => {
  const early = lines.findIndex((l) => /^\s*if\s*\([^)]*\)\s*return\s*<PageSkeleton\b/.test(l))
  const reg = lines.findIndex((l) => /return registerFlusher\(flush\)/.test(l))
  assert.ok(reg > 0, '没找到 flusher 注册点')
  const block = lines.slice(Math.max(0, reg - 18), reg + 1).join('\n')
  assert.ok(!/\bvoid\s+writeRow\s*\(/.test(block), 'flusher 直接引用了 writeRow，首屏骨架态会踩 TDZ 静默丢改动')
  assert.ok(/writeRowRef\.current/.test(block), 'flusher 必须经 writeRowRef.current 调最新闭包')
  const def = lines.findIndex((l) => /const\s+writeRow\s*=/.test(l))
  const assign = lines.findIndex((l) => /writeRowRef\.current\s*=\s*writeRow/.test(l))
  assert.ok(def > early, 'writeRow 定义位置变了，测试锚点需复核')
  assert.ok(assign > def, '每次渲染都要把最新 writeRow 交给 ref')
})

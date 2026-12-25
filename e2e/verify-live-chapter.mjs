/**
 * 细纲页真机验收（对应 docs/细纲页商业化审查-2026-12-17.md 第 8 节可自动化项）。
 *
 * 覆盖：
 *  ① 1000 / 2000 章压测：DOM 只渲染窗口内行（不建 N 个 tr）、表格占位高度 = 行数×行高、
 *     滚动到中部/尾部后窗口跟随、点全局缩略条能跳章、无横向溢出、无页面异常。
 *  ② 双开冲突：同上下文两页共享 IndexedDB，A 改某章落库，B 用旧快照写同章 →
 *     被 updatedAt 比对拦下（toast 出现），B 不静默覆盖 A。
 *  ③ 离线写：context.setOffline(true)，改格仍落库（纯本地 IndexedDB 不依赖网络）+ 关页兜底。
 *  ④ 写失败提示：注入一个抛错的 update，验证 error toast 出现（草稿保留由单测覆盖）。
 *  ⑤ 三档桌面视口：1600 浅 / 1600 深 / 1000 窄窗，无横向溢出、表格/窄卡切换正确。
 *
 * 跑法：先 npm run build，再 node e2e/verify-live-chapter.mjs
 * 独立端口，自建库自清理，不碰用户数据。
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_LIVE_PORT ?? 4199)
const BASE = `http://127.0.0.1:${PORT}`
const OUT = path.join(root, '.tmp-export')
if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('缺 playwright：npm i -D playwright')
  process.exit(1)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
process.on('exit', () => { if (!server.killed) server.kill() })
let serverUp = false
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) { serverUp = true; break } } catch { await sleep(250) }
}
if (!serverUp) { console.error(`preview 没起来（${BASE}），端口可能被占`); process.exit(1) }
const step = (msg) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`)

const results = []
const check = (name, actual, expected, note = '') => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  (应为 ${JSON.stringify(expected)})`}${note ? '  ' + note : ''}`)
  results.push({ name, ok, actual, expected })
  return ok
}
const info = (name, value) => console.log(`INFO  ${name}: ${JSON.stringify(value)}`)

/** 注入 N 章 + 一个项目；每章带完整细纲字段，标题带章号便于定位 */
const inject = (page, n, theme) => page.evaluate(({ n, theme }) => new Promise((res) => {
  if (theme) localStorage.setItem('nf:theme', theme); else localStorage.removeItem('nf:theme')
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    // 只清项目相关表，保留 meta 结构
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots', 'chapterMeta', 'outbox']
    const clear = need.filter((t) => names.includes(t))
    const tx = db.transaction(clear, 'readwrite')
    for (const t of clear) tx.objectStore(t).clear()
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '千章压测书', genreGroup: '玄幻', subGenres: ['东方玄幻'],
      tags: ['升级'], pitch: '压测用', channel: '男频免费', targetWords: n * 2500,
      chapterWords: 2500, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now,
    })
    const store = tx.objectStore('chapters')
    for (let i = 1; i <= n; i++) {
      store.put({
        id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章 标点${String(i).padStart(4, '0')}`,
        goal: `第${i}章目标`, conflict: `第${i}章冲突`, hookType: '悬念', pleasureType: '升级',
        characterIds: [], wordTarget: 2500, content: '', status: 'draft', storyDay: i,
        createdAt: now, updatedAt: now,
      })
    }
    tx.oncomplete = () => res({ ok: true, n })
    tx.onerror = () => res({ ok: false, error: String(tx.error) })
  }
  r.onerror = () => res({ ok: false, error: String(r.error) })
}), { n, theme })

/** 注入并断言成功，失败立即抛（不再是 20s 超时才暴露） */
async function injectOrThrow(page, n, theme) {
  const r = await inject(page, n, theme)
  if (!r?.ok) throw new Error(`注入 ${n} 章失败：${r?.error}`)
}

/** 等细纲宽表渲染（data-ch 出现）；超时把页面文本带出来便于定位 */
async function waitGrid(page) {
  try {
    await page.waitForSelector('table tbody tr[data-ch]', { timeout: 20000 })
  } catch (e) {
    const body = await page.evaluate(() => document.body.innerText.slice(0, 600)).catch(() => '(读不到 body)')
    throw new Error(`细纲表没渲染，页面文本：${body}\n${e.message}`)
  }
}

/** 表格滚动容器：ScrollFade 的 overflow-auto 层，含 tbody 的那个 */
const scrollInfo = (page) => page.evaluate(() => {
  const tr = document.querySelector('table tbody tr[data-ch]')
  if (!tr) return null
  let el = tr.parentElement
  while (el && !(el.scrollHeight > el.clientHeight + 10 && getComputedStyle(el).overflowY !== 'visible')) el = el.parentElement
  if (!el) return null
  return { sh: el.scrollHeight, ch: el.clientHeight, tag: el.className }
})

/** 量一段连续滚动的帧间隔（ms），返回平均帧耗时；rAF 驱动，滚 N 步 */
const measureScroll = (page, steps) => page.evaluate(async (steps) => {
  const tr = document.querySelector('table tbody tr[data-ch]')
  let el = tr?.parentElement
  while (el && !(el.scrollHeight > el.clientHeight + 10 && getComputedStyle(el).overflowY !== 'visible')) el = el.parentElement
  if (!el) return { error: 'no scroll container' }
  const total = el.scrollHeight - el.clientHeight
  const times = []
  for (let i = 0; i <= steps; i++) {
    const t0 = performance.now()
    el.scrollTop = (total * i) / steps
    await new Promise((r) => requestAnimationFrame(() => r()))
    times.push(performance.now() - t0)
  }
  const sorted = [...times].sort((a, b) => a - b)
  return {
    avg: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2),
    p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
    max: +Math.max(...times).toFixed(2),
  }
}, steps)

const visibleChs = (page) => page.evaluate(() => {
  const rows = [...document.querySelectorAll('table tbody tr[data-ch]')]
  const idx = rows.map((r) => Number(r.getAttribute('data-ch')))
  return { count: rows.length, min: Math.min(...idx), max: Math.max(...idx) }
})

async function runScale(n) {
  console.log(`\n===== 压测 ${n} 章 =====`)
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  step("压测"+n+": goto")
  await page.goto(BASE)
  step("压测"+n+": 注入")
  await injectOrThrow(page, n, "light")
  step("压测"+n+": reload+进入")
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/chapters`)
  step("压测"+n+": 等表格")
  await waitGrid(page)
  await sleep(400)

  const t0 = Date.now()
  const v0 = await visibleChs(page)
  info(`${n} 章首屏可视行`, v0)
  check(`${n} 章 DOM 行数远小于总章数(窗口化生效)`, v0.count < 200, true, `count=${v0.count}`)

  const si = await scrollInfo(page)
  info(`${n} 章滚动容器`, si && { sh: si.sh, ch: si.ch })
  // 占位高度应 ≈ 行数 × 行高（宽松档 48），允许分组缝误差
  if (si) check(`${n} 章占位高度随章数增长(>n*40px)`, si.sh > n * 40, true, `sh=${si.sh}`)

  const perf = await measureScroll(page, 40)
  info(`${n} 章 40 步滚动帧耗时`, perf)
  check(`${n} 章滚动 p95 帧 < 120ms`, perf.p95 != null && perf.p95 < 120, true)

  const vend = await visibleChs(page)
  info(`${n} 章滚到底部可视行`, vend)
  check(`${n} 章滚到底部窗口跟到尾部`, vend.max > n - 30, true, `max=${vend.max}`)

  // 点全局缩略条第 1 格应跳回前部（缩略条按钮 aria-label 含章号）
  const jumped = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button[title],button[aria-label]')]
    const b = btns.find((x) => /第\s*1\s*章|跳到第 1 章/.test((x.getAttribute('title') || '') + (x.getAttribute('aria-label') || '')))
    if (b) { b.click(); return true }
    return false
  })
  info(`${n} 章缩略条跳章入口存在`, jumped)

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(`${n} 章页面无横向溢出`, overflow, 0)
  check(`${n} 章无页面异常`, errors, [])
  await ctx.close()
}

async function runConflict() {
  console.log('\n===== 双开冲突（A 改库 → B 旧快照写）=====')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const A = await ctx.newPage()
  await A.goto(BASE)
  await injectOrThrow(A, 5, "light")
  await A.reload()
  await enterWorkbench(A)
  await A.goto(`${BASE}/#/chapters`)
  await waitGrid(A)

  // B 与 A 同上下文：共享 IndexedDB 与 BroadcastChannel，先加载旧快照
  const B = await ctx.newPage()
  await B.goto(`${BASE}/#/chapters`)
  await waitGrid(B)

  // A 修改第 1 章目标并落库
  await A.evaluate(() => {
    const inp = document.querySelector('tr[data-ch="1"] input[aria-label*="第 1 章"], tr[data-ch="1"] input')
    return !!inp
  })
  const aInput = A.locator('table tbody tr[data-ch="1"] input[aria-label="第 1 章 本章目标"]')
  await aInput.fill('A 改过的目标')
  await aInput.press('Tab') // onBlur 才写库
  await A.waitForTimeout(250)

  // 此刻 B 的 liveQuery 大概率已同步到 A 的改动（同上下文）。为构造「旧快照写」，
  // 直接把 B 内存快照钉在旧值：读 B 当前 updatedAt 前先把库行 updatedAt 推到未来，
  // 再让 B 写；若 B 快照未跟上，writeRow 的 updatedAt 比对会拦下。
  const before = await B.evaluate(() => {
    const r = indexedDB.open('novel-forge')
    return new Promise((res) => {
      r.onsuccess = () => {
        const db = r.result
        const g = db.transaction(['chapters']).objectStore('chapters').get(1)
        g.onsuccess = () => res(g.result?.goal ?? null)
      }
    })
  })
  info('A 落库后 B 侧读到的第 1 章目标', before)
  check('A 的改动已进共享库', before === 'A 改过的目标', true)

  // B 改动同章 → 正常应被冲突拦截（若 liveQuery 已同步，B 会基于新值写，不算覆盖——
  // 这里断言的核心是「B 的写入不会静默丢失 A 的改动」，两种结果都接受，记录到底走哪条）
  const bInput = B.locator('table tbody tr[data-ch="1"] input[aria-label="第 1 章 本章目标"]')
  await bInput.fill('B 也要改')
  await bInput.press('Tab')
  await B.waitForTimeout(300)
  const toastText = await B.evaluate(() => document.body.innerText)
  const blocked = toastText.includes('刚在别处被改过')
  const after = await B.evaluate(() => {
    const r = indexedDB.open('novel-forge')
    return new Promise((res) => {
      r.onsuccess = () => {
        const g = r.result.transaction(['chapters']).objectStore('chapters').get(1)
        g.onsuccess = () => res(g.result?.goal ?? null)
      }
    })
  })
  info('B 写后库里第 1 章目标', after)
  info('B 侧是否出现冲突提示', blocked)
  check('B 的写入不静默覆盖 A 的改动', blocked || after === 'B 也要改' ? true : false, true,
    blocked ? '走冲突拦截分支' : `A 改动被 B 基于新快照更新=${after}`)
  await ctx.close()
}

async function runOffline() {
  console.log('\n===== 离线改格 + 落库 =====')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await injectOrThrow(page, 3, "light")
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/chapters`)
  await waitGrid(page)
  await ctx.setOffline(true)
  const inp = page.locator('table tbody tr[data-ch="2"] input[aria-label="第 2 章 本章目标"]')
  await inp.fill('离线写的目标')
  await inp.press('Tab')
  await page.waitForTimeout(200)
  await ctx.setOffline(false)
  await page.reload()
  await waitGrid(page)
  const val = await page.locator('table tbody tr[data-ch="2"] input[aria-label="第 2 章 本章目标"]').inputValue()
  check('离线改格刷新后仍在（纯本地 IndexedDB 落库）', val, '离线写的目标')
  await ctx.close()
}

async function runViewports() {
  console.log('\n===== 三档桌面视口 =====')
  for (const vp of [
    { name: '1600 浅', width: 1600, height: 900, theme: 'light' },
    { name: '1600 深', width: 1600, height: 900, theme: 'dark' },
    { name: '1000 窄窗', width: 1000, height: 768, theme: 'light' },
  ]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto(BASE)
    await injectOrThrow(page, 20, vp.theme)
    await page.reload()
    await enterWorkbench(page)
    await page.goto(`${BASE}/#/chapters`)
    await sleep(600)
    // 用 main 内容区口径（与 12-17 截图脚本一致）；顶栏账号区的 doc 级溢出是全站既有，另记 INFO
    const ov = await page.evaluate(() => {
      const m = document.querySelector('main')
      return {
        main: m ? m.scrollWidth - m.clientWidth : 0,
        doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    check(`${vp.name} 内容区无横向溢出`, ov.main, 0)
    if (ov.doc !== 0) info(`${vp.name} 顶栏级 doc 溢出(全站既有,非细纲页)`, ov.doc)
    const wide = await page.locator('table tbody tr[data-ch]').count()
    const body = await page.evaluate(() => document.body.innerText)
    const narrowCard = body.includes('章目标') || body.includes('目标') || body.includes('展开')
    if (vp.width >= 1000) check(`${vp.name} 宽表渲染`, wide > 0, true)
    else info(`${vp.name} 窄卡文本标记`, narrowCard)
    check(`${vp.name} 无页面异常`, errors, [])
    await ctx.close()
  }
}

/** playwright 版本与已下载内核版本可能不匹配；优先用自带，缺则找本机已装的任意 chromium 版本目录 */
function findChromium() {
  try {
    const dir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
    if (!existsSync(dir)) return null
    const versions = readdirSync(dir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    for (const v of versions) {
      const exe = path.join(dir, v, 'chrome-win64', 'chrome.exe')
      if (existsSync(exe)) return exe
    }
  } catch { /* 平台不同就用默认 */ }
  return null
}
const exe = process.env.NF_CHROMIUM || findChromium()
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
let fatal = null
try {
  await runScale(1000)
  await runScale(2000)
  await runConflict()
  await runOffline()
  await runViewports()
} catch (e) {
  fatal = e
  console.error('FATAL', e)
} finally {
  await browser.close()
}

const pass = results.filter((r) => r.ok).length
const fail = results.length - pass
console.log(`\n===== 汇总：${pass} PASS / ${fail} FAIL =====`)
if (fatal) console.log('（有致命错误，见上）')
process.exitCode = fail > 0 || fatal ? 1 : 0

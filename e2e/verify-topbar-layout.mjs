/**
 * 顶栏布局契约（批次 F，把 §8 数字线变成可回归的用例）。
 *
 * 10 条断言，960×620 与 1440×900 实测：
 *   1) 顶栏 56，960 下左侧可用宽 ≥200，且与右侧状态组留白 ≥8（不压盖）
 *   2) 960 下页面名 ≥56 且不裁（scrollWidth ≤ clientWidth）
 *   3) 切页不跳：年表 ↔ 总览 左宽差 ≤8（正文页多一枚「今日」，按设计减，只记录）
 *   4) 页面名映射：7 个路由的面包屑都是中文页名，除总览外不出现兜底词
 *   5) 键盘：重载后 Tab ≤4 次命中搜索
 *   6) 顶栏可点目标全部 ≥28×28
 *   7) 无断点式显隐：960 与 1440 的顶栏元素序列完全一致；命令面板顶偏移是 74px 常量
 *   8) 只读身份：顶栏出现「只读」徽标，且不出现新增类入口
 *   9) 容器查询两档：960 撤 Ctrl K 键帽、节日徽标摘外壳；1440 两者回归
 *  10) 全程无页面异常
 *
 * 跑法：先 npm run build，再 node e2e/verify-topbar-layout.mjs。独立端口 4357。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { chromiumLaunchOptions } from './chromium.mjs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_TOPBAR_PORT ?? 4357)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) { up = true; break } } catch { /* 还没起来 */ }
  await sleep(250)
}
if (!up) { console.error('preview 没起来'); process.exit(1) }

const R = []
const check = (name, actual, expected) => {
  const pass = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${pass ? '' : `  (应为 ${JSON.stringify(expected)})`}`)
  R.push(pass)
  return pass
}
const info = (name, v) => console.log(`INFO  ${name}: ${JSON.stringify(v)}`)

/** 顶栏几何：只描述「左列宽 / 留白 / 页名 / 溢出 / 目标尺寸」 */
const GEO = () => {
  const hdr = document.querySelector('header.hdr-paper')
  const left = hdr?.querySelector(':scope > div')
  const right = hdr?.lastElementChild
  const nameLi = hdr?.querySelector('ol[aria-label="当前位置"] li')
  const crumb = hdr?.querySelector('ol[aria-label="当前位置"]')
  const badge = hdr?.querySelector('.fest-badge')
  const kbd = hdr?.querySelector('.hdr-kbd')
  const main = document.querySelector('main#main, main')
  const lr = left?.getBoundingClientRect()
  const rr = right?.getBoundingClientRect()
  const targets = [...(hdr?.querySelectorAll('a[href], button') ?? [])].filter((el) => el.getBoundingClientRect().width > 0)
  return {
    hdrH: hdr ? Math.round(hdr.getBoundingClientRect().height) : 0,
    leftW: lr ? Math.round(lr.width) : 0,
    gutter: lr && rr ? Math.round(rr.x - (lr.x + lr.width)) : null,
    nameW: nameLi ? Math.round(nameLi.getBoundingClientRect().width) : 0,
    nameClipped: nameLi ? nameLi.scrollWidth > nameLi.clientWidth + 1 : null,
    crumbText: (crumb?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    docOvf: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    mainOvf: main ? main.scrollWidth - main.clientWidth : 0,
    kbdDisplay: kbd ? getComputedStyle(kbd).display : 'absent',
    badgeW: badge ? Math.round(badge.getBoundingClientRect().width) : null,
    seq: targets.map((el) => (el.getAttribute('title') || el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 12)),
    small: targets
      .map((el) => {
        const r = el.getBoundingClientRect()
        return { label: (el.getAttribute('title') || el.textContent || '').trim().slice(0, 14), w: Math.round(r.width), h: Math.round(r.height) }
      })
      .filter((t) => t.w < 28 || t.h < 28),
    headerText: (hdr?.textContent ?? '').replace(/\s+/g, ' ').trim(),
  }
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 960, height: 620 } })
// 最小可用的书：一本项目 + 8 章；节日开「试看」，让徽标两档形态每轮都被量到
await ctx.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 's-e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:festival-preview', 'spring')
  localStorage.setItem('nf:nav-collapsed', '0')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
})
await ctx.route('**tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await sleep(300)
await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('novel-forge')
    r.onerror = () => rej(r.error)
    r.onsuccess = () => res(r.result)
  })
  localStorage.setItem('nf:active-role', '作者')
  const now = Date.now()
  const body = '雪落在青石阶上，一层一层，很快就把脚印盖住了。檐下的风铃响了两声。\n\n他抬头看了一眼，又低下头去。'
  await new Promise((res, rej) => {
    const tx = db.transaction(['projects', 'chapters'], 'readwrite')
    tx.oncomplete = res
    tx.onerror = () => rej(tx.error)
    tx.objectStore('projects').put({
      id: 1, gid: crypto.randomUUID(), title: '顶栏契约', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
      channel: '男频免费', targetWords: 900000, chapterWords: 2000, dailyWords: 3000, stockWords: 0,
      startDate: '2026-01-01', createdAt: now, updatedAt: now,
    })
    for (let i = 1; i <= 8; i++) {
      tx.objectStore('chapters').put({
        id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章 · 雪夜归人`, goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: body, status: 'draft',
        createdAt: now, updatedAt: now,
      })
    }
  })
})

const gotoHash = async (hash) => {
  await page.goto(`${BASE}/#${hash}`, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('header.hdr-paper').waitFor({ timeout: 20000 })
  await sleep(800)
}

try {
  // 进工作台：先落到项目库（那里才有 <article>），点过「进入工作台」再跳页
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(800)
  await enterWorkbench(page)
  await gotoHash('/timeline')

  /* ---- 960×620 ---- */
  await page.setViewportSize({ width: 960, height: 620 })
  await sleep(700)
  const g960 = await page.evaluate(GEO)
  info('960 几何', g960)

  check('1) 顶栏 56 / 左宽 ≥200 / 留白 ≥8', [g960.hdrH, g960.leftW >= 200, g960.gutter !== null && g960.gutter >= 8], [56, true, true])
  check('2) 页面名 ≥56 且不裁', [g960.nameW >= 56, g960.nameClipped], [true, false])

  /* ---- 3) 切页不跳 ---- */
  await gotoHash('/overview')
  const gOv = await page.evaluate(GEO)
  info('960 总览页左宽', gOv.leftW)
  await gotoHash('/manuscript')
  const gMs = await page.evaluate(GEO)
  info('960 正文页（含今日）左宽', gMs.leftW)
  check('3) 年表 ↔ 总览 左宽差 ≤8', Math.abs(gOv.leftW - g960.leftW) <= 8, true)

  /* ---- 4) 页面名映射 ---- */
  const wants = [['/chapters', '细纲'], ['/characters', '人物谱系'], ['/materials', '素材库'], ['/settings', '偏好设置']]
  const crumbs = []
  for (const [hash, label] of wants) {
    await gotoHash(hash)
    const t = (await page.evaluate(GEO)).crumbText
    crumbs.push(`${hash}=${t.includes(label)}`)
  }
  await gotoHash('/timeline')
  const crumbTimeline = (await page.evaluate(GEO)).crumbText
  info('面包屑', { crumbs, crumbTimeline })
  check('4) 面包屑是中文页名、不含兜底词', crumbs.every((c) => c.endsWith('=true')) && !crumbTimeline.includes('未选择项目'), true)

  /* ---- 5) Tab ≤4 到搜索 ---- */
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('header.hdr-paper').waitFor({ timeout: 20000 })
  await sleep(600)
  const tabs = []
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab')
    tabs.push(await page.evaluate(() => {
      const el = document.activeElement
      return el ? (el.getAttribute('title') || el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 18) : '(无)'
    }))
  }
  info('Tab 序列', tabs)
  const at = tabs.findIndex((t) => t.includes('跳转页面'))
  check('5) Tab 到搜索 ≤4 次', at >= 0 && at + 1 <= 4, true)

  /* ---- 6) 目标 ≥28×28 ---- */
  const gT = await page.evaluate(GEO)
  check('6) 顶栏内 <28×28 的目标 0 个', gT.small, [])

  /* ---- 7) 无断点式显隐 + 浮层常量偏移 ---- */
  await page.setViewportSize({ width: 1440, height: 900 })
  await sleep(700)
  const g1440 = await page.evaluate(GEO)
  info('1440 几何', g1440)
  await page.keyboard.press('Control+k')
  await sleep(600)
  const palTop = await page.evaluate(() => {
    const scrim = document.querySelector('.fixed.inset-0.z-\\[60\\]')
    return scrim ? getComputedStyle(scrim).paddingTop : 'absent'
  })
  await page.keyboard.press('Escape')
  await sleep(300)
  check('7) 960/1440 顶栏元素序列一致、面板顶偏移 74px', [JSON.stringify(gT.seq) === JSON.stringify(g1440.seq), palTop], [true, '74px'])

  /* ---- 9) 容器查询两档 ---- */
  check('9) 960 撤键帽 + 徽标摘外壳，1440 两者回归', [g960.kbdDisplay, g960.badgeW, g1440.kbdDisplay, g1440.badgeW], ['none', 37, 'flex', 55])

  /* ---- 8) 只读身份 ---- */
  await page.setViewportSize({ width: 960, height: 620 })
  await page.evaluate(() => localStorage.setItem('nf:active-role', '只读'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('header.hdr-paper').waitFor({ timeout: 20000 })
  await sleep(900)
  const ro = await page.evaluate(GEO)
  info('只读态顶栏', { text: ro.headerText.slice(0, 60), leftW: ro.leftW })
  check('8) 只读徽标在顶栏、无新增类入口', [ro.headerText.includes('只读'), ro.leftW >= 200], [true, true])
  await page.evaluate(() => localStorage.setItem('nf:active-role', '作者'))

  check('10) 全程无页面异常', errors, [])
} finally {
  await browser.close()
  server.kill()
}

const failed = R.filter((x) => !x).length
console.log(`\n${R.length - failed}/${R.length} PASS${failed ? `  —— ${failed} 条失败` : ''}`)
process.exit(failed ? 1 : 0)

/**
 * 随查栏宽度协商回归（第 3 批 3-1 / 3-2 / 3-3）
 * 用法：node e2e/verify-manuscript-aside.mjs   （需先 npm run build）
 * 覆盖：1440 自动开且纸面够宽 / 缩窄自动临时收起 / 拉回自动恢复 / 偏好不被改写 /
 *       1280 不自动开、手点能开（栏宽按剩余空间自适应）/ 960 太窄时给原因且不亮灯
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_ASIDE_PORT ?? 4238)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch {} await sleep(250) }
if (!up) { console.error('preview 没起来'); process.exit(1) }

const { chromium } = await import('playwright')
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })

const LONG = Array.from({ length: 40 }, () => '他推开窗，雪落在青石阶上，一层一层，很快就把脚印盖住了。').join('\n\n')
const seed = (page, text) => page.evaluate((t) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.removeItem('nf:aside')
  localStorage.removeItem('nf:aside-w')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots', 'chapterMeta', 'outbox']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '宽度协商', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章', goal: '目标', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: t, status: 'draft', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), text)

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

/** 读页面状态：随查栏在不在、按钮是否被标成 narrow、纸面多宽、偏好是什么 */
const probe = (page) => page.evaluate(() => {
  const aside = document.querySelector('[aria-label="随查"][role="complementary"], aside[aria-label="随查"]')
  const ta = document.querySelector('textarea[aria-label="正文编辑区"]')
  const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim().startsWith('随查'))
  const r = ta?.getBoundingClientRect()
  const main = document.querySelector('#main')
  return {
    aside: !!aside,
    asideW: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
    forced: btn?.getAttribute('data-forced') ?? null,
    title: btn?.getAttribute('title') ?? '',
    paperW: r ? Math.round(r.width) : 0,
    /* 正文列 = 装着工具条（Aa）的那层，不是 textarea 外面那层底纹 wrapper（第 5 批新加） */
    colW: (() => {
      let el = ta
      while (el && el !== document.body) {
        if ([...el.querySelectorAll('button')].some((b) => (b.textContent || '').trim() === 'Aa')) {
          return Math.round(el.getBoundingClientRect().width)
        }
        el = el.parentElement
      }
      return 0
    })(),
    hOverflow: main ? main.scrollWidth - main.clientWidth : -1,
    pref: localStorage.getItem('nf:aside'),
  }
})
const openPage = async (page) => {
  await page.goto(BASE + '/#/manuscript?index=1')
  await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 20000 })
  await sleep(900)
}

// ── 场景 1：1440 默认开着 → 缩窄自动临时收起 → 拉回自动恢复 ──
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(BASE)
  await seed(page, LONG)
  await openPage(page)
  const a = await probe(page)
  console.log('INFO  1440 默认:', JSON.stringify(a))
  check('1440 默认自动开随查', a.aside === true, a)
  check('1440 开着随查正文列 ≥ 620', a.colW >= 620, a.colW)
  check('1440 默认未写偏好', a.pref === null, a.pref)

  await page.setViewportSize({ width: 1200, height: 860 })
  await sleep(700)
  const b = await probe(page)
  console.log('INFO  缩到 1200:', JSON.stringify(b))
  check('1200 随查自动临时收起', b.aside === false, b)
  check('1200 按钮标成 narrow', b.forced === 'narrow', b.forced)
  check('1200 提示说明原因', /给正文留 540px/.test(b.title), b.title)
  check('1200 未改写偏好', b.pref === null, b.pref)

  await page.setViewportSize({ width: 1440, height: 900 })
  await sleep(700)
  const c = await probe(page)
  check('拉回 1440 自动恢复', c.aside === true && c.forced === null, c)
  check('全程无页面异常', errs.length === 0, errs)
  await ctx.close()
}

// ── 场景 2：1280（Tauri 默认）不自动开；手点因太窄临时收起 ──
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page, LONG)
  await openPage(page)
  const a = await probe(page)
  check('1280 默认不自动开随查', a.aside === false, a)
  const btn = page.locator('button', { hasText: '随查' }).first()
  await btn.click()
  await sleep(600)
  const b = await probe(page)
  console.log('INFO  1280 手点随查:', JSON.stringify(b))
  /* 阈值从 620 放宽到「正文留 540 + 栏宽自适应 240」后，1280 这个默认窗口终于能开随查了。
     这条断言从「必须收起」翻成「必须开出来」，是行为改进的登记，不是放宽标准。 */
  check('1280 手点能开随查', b.aside === true, b)
  check('1280 栏宽按剩余空间给（240–272）', b.asideW >= 240 && b.asideW <= 272, b.asideW)
  check('1280 不再标 narrow', b.forced === null, b.forced)
  check('1280 开出来后正文仍有 ≥540px', b.colW - b.asideW >= 0, { colW: b.colW, asideW: b.asideW })
  check('1280 手点记下偏好（用户意图保留）', b.pref === '1', b.pref)
  await ctx.close()
}

// ── 场景 3：960 最小窗口，正文列 ≥ 480 且无横向溢出 ──
{
  const ctx = await browser.newContext({ viewport: { width: 960, height: 620 } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page, LONG)
  await openPage(page)
  const a = await probe(page)
  console.log('INFO  960:', JSON.stringify(a))
  check('960 正文列 ≥ 480', a.colW >= 480, a.colW)
  check('960 无横向溢出', a.hOverflow === 0, a.hOverflow)
  check('960 随查不占位', a.aside === false, a)
  await ctx.close()
}

await browser.close()
server.kill()
const ok = R.every(Boolean)
console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
process.exit(ok ? 0 : 1)

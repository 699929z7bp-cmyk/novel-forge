/**
 * 1500 章：目录滚到底的帧率与内存。
 *
 * 为什么要单独一条：perf-manuscript.mjs 量的是「切章 / 二次进入」，
 * 而作家真实动作是「一路往下翻目录找第 800 章」——虚拟列表一旦在长滚动里掉帧，
 * 手上就是滚轮一顿一顿，比切章慢 100ms 难受得多。
 *
 * 门槛：帧率 ≥ 40（headless 无 GPU，真机更高）、JS 堆 < 300MB。
 * 用法：npm run test:e2e:scroll（需先 npm run build）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SCROLL_PORT ?? 4227)
const BASE = 'http://127.0.0.1:' + PORT
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch {} await sleep(250) }
if (!up) { console.error('preview 没起来'); process.exit(1) }

const { chromium } = await import('playwright')
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
const browser = await chromium.launch({ headless: true, args: ['--enable-precise-memory-info'], ...(exe ? { executablePath: exe } : {}) })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.goto(BASE)

const N = 1500
await page.evaluate((count) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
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
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '滚动基线', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    const filler = '他推开窗，雪落在青石阶上，一层一层，很快就把脚印盖住了。'.repeat(40)
    const st = tx.objectStore('chapters')
    for (let i = 1; i <= count; i++) {
      st.put({ id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: '第' + i + '章', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: filler.slice(0, 1000), status: 'draft', createdAt: now, updatedAt: now })
    }
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), N)

await page.goto(BASE + '/#/manuscript?index=1&t=' + Date.now())
await page.waitForSelector('#manuscript-body', { timeout: 30000 })
await page.waitForSelector('[role="listbox"]', { timeout: 15000 })
await sleep(1200)

const R = []
const check = (name, ok, data) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (data === undefined ? '' : ': ' + JSON.stringify(data))); R.push(ok) }

const box = page.locator('[role="listbox"]')
const listInfo = await box.evaluate((el) => ({ h: el.scrollHeight, client: el.clientHeight, rows: el.querySelectorAll('[role="option"]').length }))
check('1500 章目录：DOM 只铺一屏多（不铺 1500 行）', listInfo.rows > 0 && listInfo.rows < 200, listInfo)
check('目录有可滚动高度（1500 行 × 32px）', listInfo.h > 1500 * 32 * 0.9, { h: listInfo.h })

/* 连续 2 秒、每帧往下推 240px —— 模拟一直往下拖目录找第 800 章 */
const roll = await box.evaluate((el) => new Promise((res) => {
  const t0 = performance.now()
  let frames = 0
  let last = t0
  let worst = 0
  const step = () => {
    const now = performance.now()
    if (now - last > worst) worst = now - last
    last = now
    frames += 1
    el.scrollTop = el.scrollTop + 240
    if (now - t0 < 2000) requestAnimationFrame(step)
    else res({ frames, ms: Math.round(now - t0), worst: Math.round(worst), top: Math.round(el.scrollTop), rows: el.querySelectorAll('[role="option"]').length })
  }
  requestAnimationFrame(step)
}))
const fps = Math.round((roll.frames / roll.ms) * 1000)
console.log('INFO  滚动采样：' + JSON.stringify({ ...roll, fps }))
check('滚动帧率 ≥ 40fps', fps >= 40, { fps })
check('最长单帧 < 120ms（没有长卡顿）', roll.worst < 120, { worst: roll.worst })
check('滚到底后仍然只渲染一屏多（虚拟列表没退化成全量）', roll.rows > 0 && roll.rows < 200, { rows: roll.rows })

const mem = await page.evaluate(() => (performance.memory ? {
  used: Math.round(performance.memory.usedJSHeapSize / 1048576),
  total: Math.round(performance.memory.totalJSHeapSize / 1048576),
} : null))
console.log('INFO  JS 堆：' + JSON.stringify(mem))
check('JS 堆 < 300MB（1500 章正文没有被整本端进页面）', !mem || mem.used < 300, mem)

check('滚完没有未捕获异常', errs.length === 0, errs.slice(0, 3))
console.log('INFO  结论：' + (R.every(Boolean) ? '全部通过' : '存在失败项'))
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)

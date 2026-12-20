/**
 * 正文页规模基线：480 章 / 1500 章两种库，量「首屏 / 读全表 vs 读投影 / 打字 / 切章」。
 * 用法：node e2e/perf-manuscript.mjs   （需先 npm run build）
 * 这是取证脚本，不进 CI 断言；数字回落超过 50% 才值得查。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_PERF_PORT ?? 4224)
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

const seed = (page, n) => page.evaluate((count) => new Promise((res) => {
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
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '规模基线', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    /* 每章正文第一行带章号：否则「切到第 2 章成功」的判定条件（value 以同一段文字开头）恒真，
       量出来的只是 Playwright 往返，不是切章耗时。 */
    const filler = '他推开窗，雪落在青石阶上，一层一层，很快就把脚印盖住了。'.repeat(40)
    const st = tx.objectStore('chapters')
    for (let i = 1; i <= count; i++) {
      const body = `第${i}章｜` + filler.slice(0, 1000)
      st.put({ id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: body, status: 'draft', createdAt: now, updatedAt: now })
    }
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), n)

const timeStore = (page, store) => page.evaluate((name) => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const t = performance.now()
    const tx = db.transaction([name], 'readonly')
    const req = tx.objectStore(name).getAll()
    req.onsuccess = () => res({ ms: Math.round(performance.now() - t), n: req.result.length, bytes: JSON.stringify(req.result).length })
    req.onerror = () => res({ ms: -1, n: 0, bytes: 0 })
  }
  r.onerror = () => res({ ms: -1, n: 0, bytes: 0 })
}), store)

for (const n of [480, 1500]) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page, n)

  const rawChapters = await timeStore(page, 'chapters')
  console.log(`INFO  ${n} 章：chapters 全表 ${rawChapters.ms}ms / ${(rawChapters.bytes / 1024 / 1024).toFixed(2)}MB（旧路径每次进页面都要搬这一坨）`)

  const t0 = Date.now()
  await page.goto(BASE + '/#/manuscript?index=1')
  await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 60000 })
  const boot = Date.now() - t0
  await sleep(1500)

  // 二次进入：投影已经在库里，走稳定分支
  const t2 = Date.now()
  await page.reload()
  await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 60000 })
  const boot2 = Date.now() - t2
  await sleep(800)

  const rawMeta = await timeStore(page, 'chapterMeta')
  console.log(`INFO  ${n} 章：chapterMeta 全表 ${rawMeta.ms}ms / ${(rawMeta.bytes / 1024 / 1024).toFixed(2)}MB（新路径读这个）`)
  console.log(`INFO  ${n} 章：首屏到可打字 ${boot}ms（首建投影）/ ${boot2}ms（二次进入），投影行数 ${rawMeta.n}`)

  // 打字 30 字
  await page.locator('textarea[aria-label="正文编辑区"]').click()
  await page.keyboard.press('Control+End')
  const tw = Date.now()
  await page.keyboard.type('雪落无声，他数到第三十片的时候，门被敲响了，很轻，像有人用指甲刮。', { delay: 8 })
  const typeMs = Date.now() - tw
  const tRefresh = Date.now()
  await page.waitForFunction((n2) => {
    const row = [...document.querySelectorAll('button[role="option"]')][0]
    return row && /[1-9]/.test(row.textContent || '')
  }, n, { timeout: 10000 }).catch(() => {})
  const refresh = Date.now() - tRefresh
  console.log(`INFO  ${n} 章：打 37 字 ${typeMs}ms，字数刷新 ${refresh}ms`)

  /* 切章：两套口径。
     ① 页内（performance.now）：作者真正感知的「按下 → 新章文字上屏」；
     ② 端到端（含 Playwright 的 actionability 检查 + IPC）：用于和旧数字对齐，
        它天然多出几十毫秒，不能当成产品指标。 */
  const cut = await page.evaluate(async () => {
    const opts = [...document.querySelectorAll('button[role="option"]')]
    const ta0 = document.querySelector('textarea[aria-label="正文编辑区"]')
    const before = (ta0?.value ?? '').slice(0, 6)
    const t0 = performance.now()
    opts[1].click()
    const hit = await new Promise((res) => {
      const tick = () => {
        const v = document.querySelector('textarea[aria-label="正文编辑区"]')?.value ?? ''
        if (v && v !== before && v.startsWith('第2章')) res(performance.now() - t0)
        else requestAnimationFrame(tick)
      }
      tick()
    })
    /* 再等两帧：底纹层与随查是同一轮提交之后的绘制 */
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))))
    return { hit: Math.round(hit), warm: Math.round(performance.now() - t0) }
  })
  const t1 = Date.now()
  await page.locator('button[role="option"]').nth(2).click()
  await page.waitForFunction(() => {
    const ta = document.querySelector('textarea[aria-label="正文编辑区"]')
    return ta && ta.value.startsWith('第3章')
  }, undefined, { timeout: 15000 })
  console.log(`INFO  ${n} 章：切到下一章 ${cut.hit}ms（页内，文字上屏）/ ${cut.warm}ms（含底纹两帧）；端到端口径 ${Date.now() - t1}ms`)

  // 堆：只作参考，Chromium 的 quantize 很粗
  const heap = await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1024 / 1024))
  console.log(`INFO  ${n} 章：JS 堆约 ${heap}MB`)

  await ctx.close()
}

await browser.close()
server.kill()
console.log('\n基线采集完成')
process.exit(0)

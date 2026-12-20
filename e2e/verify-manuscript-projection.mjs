/**
 * 正文页投影改造回归：目录读投影、正文只取当前章、改字后只重算那章。
 * 用法：node e2e/verify-manuscript-projection.mjs   （需先 npm run build）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_PROJ_PORT ?? 4223)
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

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

const seed = (page, count = 3) => page.evaluate((n) => new Promise((res) => {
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
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '投影回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    const mk = (id, index, title, content) => ({ id, gid: crypto.randomUUID(), projectId: 1, index, title, goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content, status: 'draft', createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put(mk(1, 1, '第一章 雪夜', '甲'.repeat(600)))
    if (n >= 2) tx.objectStore('chapters').put(mk(2, 2, '第二章 灰烬', '乙'.repeat(300)))
    if (n >= 3) tx.objectStore('chapters').put(mk(3, 3, '第三章 空章', ''))
    for (let i = 4; i <= n; i++) tx.objectStore('chapters').put(mk(i, i, `第${i}章 长夜`, '丙'.repeat(150)))
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), count)

const metaRows = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const tx = db.transaction(['chapterMeta'], 'readonly')
    const st = tx.objectStore('chapterMeta')
    const out = []
    st.openCursor().onsuccess = (e) => {
      const c = e.target.result
      if (!c) { res(out); return }
      out.push({ chapterId: c.value.chapterId, index: c.value.index, title: c.value.title, wordCount: c.value.wordCount, updatedAt: c.value.updatedAt })
      c.continue()
    }
  }
  r.onerror = () => res([])
}))

const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
/* preview 里没有同步后端，/v1/rdb 的 404 是既有行为，不算页面异常 */
page.on('console', (m) => { if (m.type() === 'warning') errs.push('console.warning: ' + m.text()) })
await page.goto(BASE)
await seed(page)
const t0 = Date.now()
await page.goto(BASE + '/#/manuscript?index=1')
await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 20000 })
const boot = Date.now() - t0
await sleep(1200)
check('首屏能进正文', true, { bootMs: boot })

const rowText = await page.evaluate(() => [...document.querySelectorAll('button[role="option"]')].map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()))
check('目录显示 600 字', /600/.test(rowText.join('|')), rowText)
check('空章显示 —', rowText.some((t) => t.endsWith('—')), rowText)

const m1 = await metaRows(page)
check('投影表落了 3 行', m1.length === 3, m1)
const c1 = m1.find((r) => r.chapterId === 1)
check('第 1 章投影字数 600', c1?.wordCount === 600, c1)
check('投影带标题', c1?.title === '第一章 雪夜', c1)

const t1 = Date.now()
await page.locator('button[role="option"]').nth(1).click()
await page.waitForFunction(() => {
  const ta = document.querySelector('textarea[aria-label="正文编辑区"]')
  return ta && ta.value === '乙'.repeat(300)
}, undefined, { timeout: 8000 })
const switchMs = Date.now() - t1
check('切到第 2 章并换正文', true, { switchMs })
check('切章 ≤ 1500ms', switchMs <= 1500, switchMs)

await page.locator('textarea[aria-label="正文编辑区"]').click()
await page.keyboard.press('Control+End')
await page.keyboard.type('丙丙丙')
await sleep(3200)
const diag = await page.evaluate(() => new Promise((res) => {
  const out = { dirty: localStorage.getItem('nf:cm-dirty:1') }
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const st = db.transaction(['chapters'], 'readonly').objectStore('chapters')
    st.get(2).onsuccess = (e) => { out.len = (e.target.result?.content ?? '').length; out.tail = (e.target.result?.content ?? '').slice(-6); res(out) }
  }
  r.onerror = () => res(out)
}))
const domRows = await page.evaluate(() => [...document.querySelectorAll('button[role="option"]')].map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim()))
console.log('INFO  诊断: ' + JSON.stringify({ ...diag, domRows, errs }))
const m2 = await metaRows(page)
const c2 = m2.find((r) => r.chapterId === 2)
check('改过的章字数涨到 303', c2?.wordCount === 303, c2)
check('没改的章字数不动', m2.find((r) => r.chapterId === 1)?.wordCount === 600 && m2.find((r) => r.chapterId === 3)?.wordCount === 0, m2.map((x) => [x.chapterId, x.wordCount]))
check('投影行数没膨胀', m2.length === 3, m2.length)

const t2 = Date.now()
await page.reload()
await page.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 20000 })
const boot2 = Date.now() - t2
await sleep(600)
const typed = await page.evaluate(() => document.querySelector('textarea[aria-label="正文编辑区"]')?.value.includes('丙丙丙'))
check('刷新后正文还在', typed === true)
check('刷新二次进入 ≤ 2500ms', boot2 <= 2500, boot2)

check('全程无页面异常', errs.length === 0, errs)

/* 目录不许抢滚动：把列表滚到别处，回正文打字，列表位置必须一动不动。
   这是第 2 批 2-2 的验收项 —— 依赖里挂着 slots 就会在这里翻车。 */
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 840 } })
const p2 = await ctx2.newPage()
await p2.goto(BASE)
await seed(p2, 40)
await p2.goto(BASE + '/#/manuscript?index=20')
await p2.waitForSelector('textarea[aria-label="正文编辑区"]', { timeout: 20000 })
await p2.waitForSelector('div[role="listbox"]', { timeout: 20000 })
await sleep(1500)
const list = p2.locator('div[role="listbox"]')
const scrollBefore = await list.evaluate((el) => { el.scrollTop = 300; return el.scrollTop })
await sleep(300)
const posBefore = await list.evaluate((el) => el.scrollTop)
await p2.locator('textarea[aria-label="正文编辑区"]').click()
await p2.keyboard.press('Control+End')
await p2.keyboard.type('不跳不跳不跳', { delay: 20 })
await sleep(1500)
const posAfter = await list.evaluate((el) => el.scrollTop)
check('滚开目录后打字，目录位置不动', posBefore > 0 && posBefore === posAfter, { posBefore, posAfter, scrollBefore })
const tailText = await p2.evaluate(() => document.querySelector('textarea[aria-label="正文编辑区"]')?.value.slice(-6) ?? '')
check('打字落在当前章（第 20 章）', tailText.includes('不跳'), tailText)

/* 目录状态不只靠颜色（第 6 批 6-5）：每行都带 data-state，读屏另有状态词 */
const dirStates = await p2.evaluate(() => [...document.querySelectorAll('[role="option"][data-state]')].map((e) => e.dataset.state))
check('目录行都带状态标记', dirStates.length > 0 && dirStates.every((x) => ['draft', 'empty', 'done'].includes(x)), dirStates.slice(0, 5))
const dirLabels = await p2.evaluate(() => [...document.querySelectorAll('[role="option"]')].slice(0, 2).map((e) => e.getAttribute('aria-label') || ''))
check('目录行读屏念得出状态', dirLabels.length > 0 && dirLabels.every((t) => /章/.test(t) && /(草稿|空章|已完稿)/.test(t)), dirLabels)

/* 浮层键盘闭环（第 4 批 4-3）：批注 / 历史换成 Dialog 之后，
   Esc 只关一层、关掉把焦点还给按钮、Tab 走不出面板 */
const annBtn = p2.locator('button', { hasText: /^批注/ }).first()
const historyBtn = p2.locator('button', { hasText: /· 历史/ }).first()

await annBtn.click()
await sleep(400)
check('批注面板打开', (await p2.locator('[role="dialog"][aria-label="本章批注"]').count()) === 1)
await p2.locator('[role="dialog"][aria-label="本章批注"] button').first().focus()
await p2.keyboard.press('Shift+Tab')
const stayInPanel = await p2.evaluate(() => !!document.activeElement?.closest('[role="dialog"][aria-label="本章批注"]'))
check('批注面板 Tab 循环不出界', stayInPanel === true)
await p2.keyboard.press('Escape')
await sleep(400)
check('批注面板 Esc 关掉', (await p2.locator('[role="dialog"][aria-label="本章批注"]').count()) === 0)
check('批注关闭后焦点回到批注按钮', await p2.evaluate(() => (document.activeElement?.textContent || '').trim().startsWith('批注')))

await historyBtn.click()
await sleep(400)
check('历史面板打开', (await p2.locator('[role="dialog"][aria-label="历史版本"]').count()) === 1)
await p2.keyboard.press('Escape')
await sleep(400)
check('历史面板 Esc 关掉', (await p2.locator('[role="dialog"][aria-label="历史版本"]').count()) === 0)
check('历史关闭后焦点回到历史按钮', await p2.evaluate(() => /历史/.test(document.activeElement?.textContent || '')))

// 一次按键只关一层：查找条 + 批注同时开着，Esc 只收批注
await p2.keyboard.press('Control+f')
await sleep(300)
await annBtn.click()
await sleep(400)
await p2.keyboard.press('Escape')
await sleep(400)
const layered = await p2.evaluate(() => ({
  ann: !!document.querySelector('[role="dialog"][aria-label="本章批注"]'),
  find: !!document.getElementById('nf-find'),
}))
check('Esc 只关弹层，不同时关查找条', layered.ann === false && layered.find === true, layered)

await ctx2.close()
await ctx.close()
await browser.close()
server.kill()
const ok = R.every(Boolean)
console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
process.exit(ok ? 0 : 1)

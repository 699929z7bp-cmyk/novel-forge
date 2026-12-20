/**
 * 跨章替换回归（第 8 批 8-2 / 8-5）：本卷 / 全书范围、先扫后改、每章留底、整批撤销
 * 用法：node e2e/verify-manuscript-batch.mjs   （需先 npm run build）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_BATCH_PORT ?? 4245)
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

const C1 = '林轩走进院子，看见林轩站在雪里。'
const C2 = '他没回头，只把伞往林轩那边偏了偏。'
const C3 = '这一章没有那个名字，只有风。'
const ORIG = [C1, C2, C3]

const seed = (page) => page.evaluate((orig) => new Promise((res) => {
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
    const need = ['projects', 'chapters', 'characters', 'volumes', 'foreshadows', 'trash', 'snapshots', 'chapterMeta', 'outbox', 'annotations']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '批量替换回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    orig.forEach((content, i) => {
      tx.objectStore('chapters').put({ id: i + 1, gid: crypto.randomUUID(), projectId: 1, index: i + 1, title: `第${i + 1}章`, goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content, status: 'draft', createdAt: now, updatedAt: now })
    })
    // 第 1 卷认领 1…2 章；第 3 章故意不进卷，用来验「本卷不动别人」
    tx.objectStore('volumes').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一卷 雪夜', goal: '', conflict: '', climax: '', hook: '', fromChapter: 1, toChapter: 2, createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), ORIG)

const readDb = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const tx = db.transaction(['chapters', 'snapshots'], 'readonly')
    const g = tx.objectStore('chapters').getAll()
    const s = tx.objectStore('snapshots').getAll()
    let chapters = []
    let snaps = []
    g.onsuccess = () => { chapters = (g.result ?? []).sort((a, b) => a.index - b.index) }
    s.onsuccess = () => { snaps = (s.result ?? []) }
    tx.oncomplete = () => res({ contents: chapters.map((c) => c.content), reasons: snaps.map((x) => x.reason) })
  }
}))

const strip = (page) => page.evaluate(() => {
  const el = document.querySelector('[data-testid="nf-batch"]')
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : null
})

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.goto(BASE)
await seed(page)
await page.goto(BASE + '/#/manuscript?index=1&t=' + Date.now())
await page.waitForSelector('#manuscript-body', { timeout: 20000 })
await sleep(900)

await page.locator('#manuscript-body').click()
await page.keyboard.press('Control+f')
await sleep(300)
await page.locator('#nf-find').fill('林轩')
await page.locator('#nf-repl').fill('林霄')
await sleep(300)

// ── 本卷：先扫出数字，再动手 ──
await page.getByLabel('替换范围').selectOption('volume')
await sleep(200)
check('选本卷后单个「替换」被禁用', await page.locator('[data-testid="nf-replace-one"]').isDisabled())
await page.locator('[data-testid="nf-replace-all"]').click()
await sleep(1200)
let st = await strip(page)
console.log('INFO  本卷确认条:', st)
check('本卷先说清几章几处', /第 1 卷 2 章里共 3 处、涉及 2 章/.test(st ?? ''), st)
check('动手前提示会留「批量替换前」', /批量替换前/.test(st ?? ''), st)

await page.locator('[data-testid="nf-batch-go"]').click()
await sleep(1800)
st = await strip(page)
console.log('INFO  本卷完成条:', st)
check('本卷完成条报数', /第 1 卷已替换 3 处，涉及 2 章/.test(st ?? ''), st)

let db = await readDb(page)
check('第 1 章改掉了', (db.contents[0] ?? '').includes('林霄') && !(db.contents[0] ?? '').includes('林轩'), db.contents[0])
check('第 2 章改掉了', (db.contents[1] ?? '').includes('林霄') && !(db.contents[1] ?? '').includes('林轩'), db.contents[1])
check('本卷之外的第 3 章一个字没动', db.contents[2] === C3, db.contents[2])
check('打开着的正文跟着换成新内容', (await page.locator('#manuscript-body').inputValue()).includes('林霄'))
check('两章各留了一条「批量替换前」', db.reasons.filter((x) => x === '批量替换前').length === 2, db.reasons)

// ── 整批撤销 ──
await page.locator('[data-testid="nf-batch-undo"]').click()
await sleep(1800)
db = await readDb(page)
check('撤销后第 1 章回到原文', db.contents[0] === C1, db.contents[0])
check('撤销后第 2 章回到原文', db.contents[1] === C2, db.contents[1])
check('撤销前给「现在这版」也留了底（恢复前）', db.reasons.includes('恢复前'), db.reasons)
check('撤销完状态条收起', (await strip(page)) === null)

// ── 全书 ──
await page.getByLabel('替换范围').selectOption('book')
await sleep(200)
await page.locator('[data-testid="nf-replace-all"]').click()
await sleep(1200)
st = await strip(page)
console.log('INFO  全书确认条:', st)
check('全书扫的是整本 3 章', /全书 3 章里共 3 处、涉及 2 章/.test(st ?? ''), st)

await page.locator('[data-testid="nf-batch-go"]').click()
await sleep(1800)
st = await strip(page)
check('全书完成条报数', /全书已替换 3 处，涉及 2 章/.test(st ?? ''), st)
db = await readDb(page)
check('全书替换后三章状态正确', (db.contents[0] ?? '').includes('林霄') && (db.contents[1] ?? '').includes('林霄') && db.contents[2] === C3, db.contents)

// 没有命中的词：不该假装改了东西
await page.locator('#nf-find').fill('不存在的词')
await sleep(300)
await page.locator('[data-testid="nf-replace-all"]').click()
await sleep(1000)
st = await strip(page)
check('零命中时说「0 处」，不误导', /共 0 处、涉及 0 章/.test(st ?? ''), st)
await page.getByRole('button', { name: '取消' }).click()
await sleep(300)
check('点取消后状态条收起', (await strip(page)) === null)

check('全程无页面异常', errs.length === 0, errs)
console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)

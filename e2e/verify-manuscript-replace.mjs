/**
 * 文内替换回归（第 8 批 8-1）：单处替换、光标跳到下一处、全部替换、撤销、删词、Esc
 * 用法：node e2e/verify-manuscript-replace.mjs   （需先 npm run build）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_REPL_PORT ?? 4243)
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

const PARA = '林轩走进院子，看见林轩站在雪里。林轩没有说话。'
const TEXT = `${PARA}\n\n他没回头，只把伞往林轩那边偏了偏。`

const seed = (page) => page.evaluate((text) => new Promise((res) => {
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
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '替换回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: text, status: 'draft', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), TEXT)

const R = []
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
  R.push(ok)
}

const probe = (page) => page.evaluate(() => {
  const ta = document.querySelector('#manuscript-body')
  return {
    value: ta?.value ?? '',
    selStart: ta?.selectionStart ?? -1,
    selEnd: ta?.selectionEnd ?? -1,
    sel: ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : '',
    count: document.querySelector('#nf-find')?.parentElement?.textContent?.includes('/') ? document.querySelector('#nf-find').parentElement.textContent.match(/\d+\/\d+|没有/)?.[0] ?? null : null,
    repl: document.querySelector('#nf-repl')?.value ?? null,
    findOpen: !!document.querySelector('#nf-find'),
    dbContent: null,
  }
})

const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.goto(BASE)
await seed(page)
await page.goto(BASE + '/#/manuscript?index=1&t=' + Date.now())
await page.waitForSelector('#manuscript-body', { timeout: 20000 })
await sleep(900)

// 打开查找条
await page.locator('#manuscript-body').click()
await page.keyboard.press('Control+f')
await sleep(300)
check('Ctrl+F 打开查找条且带替换框', await page.locator('#nf-repl').isVisible())

await page.locator('#nf-find').fill('林轩')
await sleep(400)
const a = await probe(page)
check('四处命中计数 1/4', a.count === '1/4', a.count)
check('第一处已被选中', a.sel === '林轩', a.selStart)

// 单处替换
await page.locator('#nf-repl').fill('林霄')
await sleep(200)
await page.locator('[data-testid="nf-replace-one"]').click()
await sleep(500)
const b = await probe(page)
check('单处替换：只改一处', (b.value.match(/林霄/g) ?? []).length === 1, b.value)
check('单处替换：剩三处「林轩」', (b.value.match(/林轩/g) ?? []).length === 3)
check('单处替换后光标落在下一个命中上', b.sel === '林轩', { sel: b.sel, selStart: b.selStart })
check('计数刷新成 1/3', b.count === '1/3', b.count)

// 撤销这一处
await page.locator('#manuscript-body').click()
await page.keyboard.press('Control+z')
await sleep(600)
const c = await probe(page)
check('Ctrl+Z 能退回这一处替换', c.value === TEXT && (c.value.match(/林霄/g) ?? []).length === 0, c.value === TEXT)

// 全部替换
await page.locator('#nf-find').fill('林轩')
await sleep(300)
await page.locator('#nf-repl').fill('林霄')
await page.locator('[data-testid="nf-replace-all"]').click()
await sleep(800)
const d = await probe(page)
check('全部替换：四处全改', (d.value.match(/林霄/g) ?? []).length === 4, d.value)
check('全部替换：一处「林轩」不剩', (d.value.match(/林轩/g) ?? []).length === 0)

// 一次撤销退回整批
await page.locator('#manuscript-body').click()
await page.keyboard.press('Control+z')
await sleep(700)
const e2 = await probe(page)
check('全部替换只占一步撤销，一次 Ctrl+Z 整批退回', e2.value === TEXT, e2.value === TEXT)

// 留空＝删词
await page.locator('#nf-find').fill('林轩')
await sleep(300)
await page.locator('#nf-repl').fill('')
await page.locator('[data-testid="nf-replace-all"]').click()
await sleep(800)
const f = await probe(page)
check('替换框留空＝把这几个字删掉', (f.value.match(/林轩/g) ?? []).length === 0 && f.value.includes('走进院子'), f.value)

// 落库：等 20ms flush 之后库里也是删过的版本
await sleep(600)
const dbText = await page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const tx = r.result.transaction('chapters', 'readonly')
    const g = tx.objectStore('chapters').get(1)
    g.onsuccess = () => res(g.result?.content ?? '')
  }
}))
check('替换结果真的落库了', dbText.includes('走进院子') && !dbText.includes('林轩'), dbText.slice(0, 20))

// Esc 关闭
await page.locator('#nf-find').click()
await page.keyboard.press('Escape')
await sleep(300)
const g2 = await probe(page)
check('Esc 关掉查找条', g2.findOpen === false)
check('全程无页面异常', errs.length === 0, errs)

console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)

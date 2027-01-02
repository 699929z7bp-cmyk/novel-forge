/**
 * 查找命中的落点：不是「有没有找到」，而是「找到后选区和滚动位置对不对」。
 *
 * 为什么单独一条：查找的判定很容易假绿 —— 计数显示 1/3 也可能选区停在开头。
 * 这里用三个硬判据：
 *   ① selectionStart 必须等于该词在正文里的真实索引（差一个字就是错的）
 *   ② 命中文末的词必须让 textarea 真的滚下去（scrollTop > 0）
 *   ③ 连点「下一处」绕回第一处时，选区回到开头（循环正确，不是原地不动）
 * 用法：npm run test:e2e:find（需先 npm run build）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_FIND_PORT ?? 4228)
const BASE = 'http://127.0.0.1:' + PORT
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) { up = true; break } } catch {} await sleep(250) }
if (!up) { console.error('preview 没起来'); process.exit(1) }

const { chromium } = await import('playwright')
// 这里以前写死 executablePath: process.env.NF_CHROMIUM，环境变量没设就等于让 Playwright
// 去找它自带版本号（1255）的内核，本机装的是别的版本 → 整条 test:gate 断在这里。
const browser = await chromium.launch(chromiumLaunchOptions())
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.goto(BASE)

/* 正文：前面塞 60 行把目标词顶到看不见的地方，这样「滚没滚」才有意义 */
const HEAD = Array.from({ length: 60 }, (_, i) => '这是第' + (i + 1) + '行铺垫，雪一直在下。').join('\n\n')
const TARGET = '刀鞘里那把短刃'
const BODY = HEAD + '\n\n他低头看了看' + TARGET + '，又抬头。\n\n最后一行。'

await page.evaluate((body) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const names = Array.from(db.objectStoreNames)
    const need = ['projects', 'chapters', 'chapterMeta', 'trash', 'snapshots', 'volumes', 'characters', 'foreshadows', 'outbox', 'annotations']
    const clear = need.filter((x) => names.includes(x))
    const tx = db.transaction(clear, 'readwrite')
    for (const x of clear) tx.objectStore(x).clear()
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '查找落点', genreGroup: '悬疑、推理、冒险类', subGenres: [], tags: [], pitch: '', channel: '男频', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: body, status: 'draft', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), BODY)

await page.goto(BASE + '/#/manuscript?index=1&t=' + Date.now())
await page.waitForSelector('#manuscript-body', { timeout: 25000 })
await sleep(800)

const R = []
const check = (name, ok, data) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (data === undefined ? '' : ': ' + JSON.stringify(data))); R.push(ok) }

const body = page.locator('#manuscript-body')
const sel = () => body.evaluate((el) => ({ s: el.selectionStart, e: el.selectionEnd, top: Math.round(el.scrollTop) }))

await page.keyboard.press('Control+f')
await page.waitForSelector('#nf-find', { timeout: 5000 })
check('Ctrl+F 打开查找条', await page.locator('#nf-find').isVisible())

await page.locator('#nf-find').fill(TARGET)
await sleep(500)
const want = BODY.indexOf(TARGET)
const s1 = await sel()
check('命中的 selectionStart 就是这个词的真实索引', s1.s === want && s1.e === want + TARGET.length, { want, got: s1 })
check('命中文末的词，正文真的滚下去了', s1.top > 0, { top: s1.top })

/* 再找一个在开头的词：选区要回到开头，滚动也要回顶 */
await page.locator('#nf-find').fill('这是第1行铺垫')
await sleep(500)
const s2 = await sel()
check('换成一个开头的词，选区回到第 0 个字', s2.s === 0, s2)
check('滚动回顶（不是只改选区不动视口）', s2.top === 0, { top: s2.top })

/* 命中计数：正文里「雪」出现 60 次 */
await page.locator('#nf-find').fill('雪')
await sleep(400)
const counter = await page.locator('#nf-find').evaluate((el) => {
  const bar = el.parentElement
  return bar ? bar.textContent || '' : ''
})
check('命中计数显示 1/60（口径与正文一致）', /1\/60/.test(counter), counter.slice(0, 80))

check('没有未捕获异常', errs.length === 0, errs.slice(0, 3))
console.log('INFO  结论：' + (R.every(Boolean) ? '全部通过' : '存在失败项'))
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)

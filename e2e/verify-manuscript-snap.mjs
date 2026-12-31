/**
 * 自动存档 + 历史分组回归（第 8 批 8-3 / 8-4）
 * 用法：node e2e/verify-manuscript-snap.mjs   （需先 npm run build）
 *
 * 自动存档的间隔用 localStorage 的 nf:autosnap-gap 压到 1.5 秒来测，
 * 逻辑本身（满 10 分钟才动手）由 tests/snapshots.test.ts 里的纯函数锁住。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_SNAP_PORT ?? 4244)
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

const TEXT = '雪落在青石阶上，一层一层，很快就把脚印盖住了。'

const seed = (page) => page.evaluate((text) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:novel-project', '1')
  localStorage.setItem('nf:autosnap-gap', '1500')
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
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '存档回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now })
    tx.objectStore('chapters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第一章', goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2500, content: text, status: 'draft', createdAt: now, updatedAt: now })
    tx.oncomplete = () => res(true)
    tx.onerror = () => res(false)
  }
  r.onerror = () => res(false)
}), TEXT)

const readSnaps = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const tx = r.result.transaction('snapshots', 'readonly')
    const g = tx.objectStore('snapshots').getAll()
    g.onsuccess = () => res((g.result ?? []).map((s) => ({ reason: s.reason, at: s.at, content: s.content })))
  }
}))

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
await sleep(800)

check('起手没有任何快照', (await readSnaps(page)).length === 0)

// 打字：内容与库里那版不同，才有留版的价值
await page.locator('#manuscript-body').click()
await page.keyboard.press('Control+End')
// delay 0：三个字在同一拍打完。全量 gate 下 30ms 会被挤成两拍，1.5 秒的自动存档定时器就可能卡在「风」和「起」之间
await page.keyboard.type('风起。', { delay: 0 })
await sleep(4000)
let snaps = await readSnaps(page)
console.log('INFO  第一次等 4 秒:', JSON.stringify(snaps.map((s) => s.reason)))
check('满间隔后自动留了一版', snaps.length === 1, snaps.length)
check('自动留的 reason 是「自动存档」', snaps[0]?.reason === '自动存档', snaps[0]?.reason)
/* 自动存档是定时器驱动的：打字 3 个字要 90 ms，这一拍可能落在最后一个「。」之前，
   所以只断「刚打的字已经进版」，不去卡标点（卡标点等于用测试的时序赌产品的定时器）。 */
check('存的是刚打过的内容', (snaps[0]?.content ?? '').includes('风起'), snaps[0]?.content?.slice(-8))

// 不打字：内容没变，不该继续堆版本
await sleep(3500)
snaps = await readSnaps(page)
check('内容没变就不再留（不是每 1.5 秒存一版）', snaps.length === 1, snaps.length)

// 再打字：两分钟去抖之内也不重复留
await page.keyboard.type('又一句。', { delay: 30 })
await sleep(3500)
snaps = await readSnaps(page)
check('两分钟内不重复留版（去抖生效）', snaps.length === 1, snaps.length)

// 历史浮层：分组 + 桶说明 + 清理入口
/* 底栏那颗「历史」的 title 会随存档状态变（「点开看这一章的历史版本」/「这一章已存 15:01 · 点开看历史版本」），
   按整串匹配会随状态假红，这里只认「历史版本」四个字。 */
await page.getByTitle(/历史版本/).click()
await sleep(600)
const dlg = await page.evaluate(() => {
  const d = document.querySelector('[role="dialog"][aria-label="历史版本"]')
  return d ? d.textContent.replace(/\s+/g, ' ').trim() : null
})
console.log('INFO  历史浮层:', dlg)
check('历史按「今天」分组', /今天 · 1 版/.test(dlg ?? ''), dlg)
check('列表里能看到「自动存档」', (dlg ?? '').includes('自动存档'))
check('底下写清了三桶保留规则', /手动留 20 · 自动留 12 · 危险操作不限量/.test(dlg ?? ''), dlg)
check('有「清理 30 天前的自动存档」入口', (dlg ?? '').includes('清理 30 天前的自动存档'))

// 清理按钮要二次确认，不能一点就删
await page.getByRole('button', { name: '清理 30 天前的自动存档' }).click()
await sleep(300)
const armed = await page.evaluate(() => document.querySelector('[role="dialog"][aria-label="历史版本"]')?.textContent ?? '')
check('清理需要再点一次确认', armed.includes('确认清理（30 天前的自动存档）'))
const stillOne = await readSnaps(page)
check('没确认前一条都没删', stillOne.length === 1, stillOne.length)
check('全程无页面异常', errs.length === 0, errs)

console.log(`\n${R.filter(Boolean).length}/${R.length} PASS`)
await browser.close()
server.kill()
process.exit(R.every(Boolean) ? 0 : 1)

/**
 * 设定页 · 第 5 批 U-7 回归：长列表窗口渲染。
 *
 * 五件事：
 *   1. 320 条时首屏只渲染 60 行（DOM 数量是性能，不是审美）
 *   2. 底部写「已显示 60 / 320」并给「显示全部」出口
 *   3. 滚到底部附近自动加一批
 *   4. 「显示全部」后 320 行全在
 *   5. End 键直达最后一条，且那一条真的滚进了可视区
 *
 * 跑法：先 npm run build，再 node e2e/setting-b17.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4201)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}
process.on('exit', () => !server.killed && server.kill())

const fail = []
const check = (name, actual, expected) => {
  const good = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${good ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${good ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!good) fail.push(name)
}
const ok = (name, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
  if (!cond) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  await new Promise((res) => {
    const req = indexedDB.open('novel-forge')
    req.onsuccess = () => {
      const db = req.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'chapters', 'terms'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'U-7 长列表', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '正文。', status: 'draft',
        createdAt: now, updatedAt: now,
      })
      // 320 条名词：名字统一 4 位编号，排序稳定
      for (let i = 1; i <= 320; i++) {
        tx.objectStore('terms').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, name: `名词${String(i).padStart(3, '0')}`,
          aliases: [], kind: '组织', definition: `第 ${i} 条的定义`, note: '', revealVolume: (i % 5) + 1,
          createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-set-list').waitFor({ timeout: 20000 })
await sleep(900)

const rows = () => page.getByTestId('nf-set-row').count()
const listText = () => page.getByTestId('nf-set-list').innerText()

/* 1. 首屏只渲染 60 行 */
check('首屏只渲染 60 行', await rows(), 60)
ok('写了「已显示 60 / 320」', /已显示 60 \/ 320/.test(await listText()))

/* 2. 滚到底部附近自动加一批 */
await page.getByTestId('nf-set-list').evaluate((el) => {
  el.scrollTop = el.scrollHeight
  el.dispatchEvent(new Event('scroll', { bubbles: true }))
})
await sleep(600)
const grown = await rows()
ok(`滚到底部后多渲染了一批（${grown} 行）`, grown > 60)

/* 3. 显示全部 */
await page.getByTestId('nf-set-more').click()
await sleep(700)
check('显示全部后 320 行都在', await rows(), 320)
ok('出口消失', (await page.getByTestId('nf-set-more').count()) === 0)

/* 4. End 直达最后一条，且滚进可视区 */
await page.getByTestId('nf-set-list').click({ position: { x: 20, y: 10 } })
await page.keyboard.press('End')
await sleep(600)
const active = await page.getByTestId('nf-set-list').getAttribute('aria-activedescendant')
ok('End 后激活项是最后一条', /set-opt-320$/.test(active ?? ''))
const inView = await page.evaluate(() => {
  const box = document.querySelector('[data-testid="nf-set-list"]')
  const el = document.querySelector('[data-row-id="320"]')
  if (!box || !el) return false
  const b = box.getBoundingClientRect()
  const e = el.getBoundingClientRect()
  return e.top >= b.top - 1 && e.bottom <= b.bottom + 1
})
ok('最后一条滚进了可视区', inView)
ok('没有未捕获报错', errors.length === 0)
if (errors.length) console.log(errors.slice(0, 3))

console.log(`\n${fail.length ? `FAILED ${fail.length}: ${fail.join(' / ')}` : 'ALL PASS'}`)
await browser.close()
server.kill()
process.exit(fail.length ? 1 : 0)

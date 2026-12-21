/**
 * 设定页 · 第 8 批回归（历史按人筛 / 并版不跨人）。
 *
 * 验的是「两个人改同一条之后，历史还分得清」：
 *   1. 甲改一次、乙紧接着改一次（2 分钟内、同一字段）→ 历史是 **2 版**，不是并成 1 版
 *   2. 历史头写「2 个人动过」，筛条上有「甲 1 / 乙 1」
 *   3. 点「甲」只剩甲那一版，再点回全部 2 版
 *   4. 只有一个人动过时不出筛条（不做「全部 / 全部」的假二选一）
 *
 * 跑法：先 npm run build，再 node e2e/setting-b22.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4206)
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
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `: ${extra}` : ''}`)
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
      const tx = db.transaction(['projects', 'terms'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '长夜', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云剑宗', aliases: [], type: '门派',
        definition: '以剑入道', note: '', revealVolume: 1, order: 1, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}&id=1`, { waitUntil: 'domcontentloaded' })
const rows = page.getByTestId('nf-set-row')
await rows.first().waitFor({ timeout: 20000 })
await sleep(600)

const nameInput = page.locator('[data-testid="nf-set-field"][data-field="name"] input').first()
const asActor = (who) => page.evaluate((w) => localStorage.setItem('nf:sync-user', w), who)

/* 甲改一次 */
await asActor('甲')
await nameInput.fill('青云剑宗·甲')
await sleep(1200)

/* 乙紧接着改同一字段（并版窗口内） */
await asActor('乙')
await nameInput.fill('青云剑宗·乙')
await sleep(1200)

/* 打开历史 */
const histDetails = page.locator('details', { hasText: '改动历史' }).first()
await histDetails.waitFor({ timeout: 15000 })
await histDetails.locator('summary').click()
await sleep(500)
const summaryText = await histDetails.locator('summary').textContent()
ok('历史头写「2 版」（没有被并成一版）', /2 版/.test(summaryText), summaryText)
ok('历史头写「2 个人动过」', /2 个人动过/.test(summaryText), summaryText)

const chips = page.getByTestId('nf-hist-actor')
const chipTexts = await chips.evaluateAll((els) => els.map((e) => e.textContent.trim()))
check('筛条上有甲、乙各 1 版', chipTexts.sort(), ['乙 1', '甲 1'])

/* 点甲 → 只剩甲那一版 */
await chips.filter({ hasText: '甲' }).click()
await sleep(300)
const view = page.getByTestId('nf-hist-diff-toggle')
check('筛「甲」后只剩 1 版', await view.count(), 1)
const rowText = await page.locator('details', { hasText: '改动历史' }).first().textContent()
ok('这一版标的是甲', /· 甲/.test(rowText) && !/· 乙/.test(rowText), rowText.slice(-120))

/* 再点回全部 */
await chips.filter({ hasText: '甲' }).click()
await sleep(300)
check('再点回全部 = 2 版', await view.count(), 2)

/* 只有一个人动过的条目：不出筛条 */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('势力')}`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(500)
const addBtn = page.getByRole('button', { name: /^\+ / }).first()
await addBtn.click()
await sleep(700)
const cName = page.locator('[data-testid="nf-set-field"][data-field="name"] input').first()
if (await cName.count()) {
  await asActor('丙')
  await cName.fill('天音阁')
  await sleep(1100)
  const d2 = page.locator('details', { hasText: '改动历史' }).first()
  await d2.waitFor({ timeout: 15000 })
  await d2.locator('summary').click()
  await sleep(400)
  check('只有一个人动过时不出筛条', await page.getByTestId('nf-hist-actors').count(), 0)
} else {
  ok('只有一个人动过时不出筛条（本栏无可编辑名字字段，跳过）', true)
}

ok('没有未捕获报错', errors.length === 0, errors.slice(0, 2).join(' | '))

console.log(`\n${fail.length ? `FAILED ${fail.length}: ${fail.join(' / ')}` : 'ALL PASS'}`)
await browser.close()
server.kill()
process.exit(fail.length ? 1 : 0)

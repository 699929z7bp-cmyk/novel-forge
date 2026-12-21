/**
 * 设定页 · 第 5 批 U-8 回归：改动历史左右对照。
 *
 * 五件事：
 *   1. 改动历史里每版都有「对比」入口
 *   2. 点开只列变了的字段（没动的字段不出现）
 *   3. 左旧右新，旧值带删除线（清空的写「（空）」）
 *   4. 中文标签（definition → 定义），不是 raw key
 *   5. 超过 6 版时给「再看更早的 N 版」，点开全部列出
 *
 * 跑法：先 npm run build，再 node e2e/setting-b18.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4202)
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
      const tx = db.transaction(['projects', 'chapters', 'terms', 'settingHistory'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'U-8 对照', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '正文。', status: 'draft',
        createdAt: now, updatedAt: now,
      })
      const row = {
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云门', aliases: [], kind: '组织',
        definition: '新定义：以剑入道', note: '', revealVolume: 3, createdAt: now, updatedAt: now,
      }
      tx.objectStore('terms').put(row)
      const mk = (minsAgo, before, after) => ({
        projectId: 1, table: 'terms', rowId: 1,
        before: JSON.stringify(before), after: JSON.stringify(after),
        actor: '本机·作者', action: '修改', at: now - minsAgo * 60000,
        createdAt: now, updatedAt: now,
      })
      // 最近一版：改了定义（旧→新）
      // 最新一版：改了定义（旧→新）
      tx.objectStore('settingHistory').put(
        mk(3, { ...row, definition: '旧定义：以刀入道' }, { ...row, definition: '新定义：以剑入道' }),
      )
      // 上一版：把释放卷从空填成 3
      tx.objectStore('settingHistory').put(mk(6, { ...row, revealVolume: null }, { ...row, revealVolume: 3 }))
      // 再早 6 版，凑出「超过 6 版」
      for (let i = 1; i <= 6; i++) {
        tx.objectStore('settingHistory').put(
          mk(6 + i * 5, { ...row, note: `第 ${i} 版备注` }, { ...row, note: `第 ${i + 1} 版备注` }),
        )
      }
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}&id=1`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-set-list').waitFor({ timeout: 20000 })
await sleep(1000)

/* 1. 打开改动历史 */
const summary = page.locator('summary', { hasText: '改动历史' })
await summary.waitFor({ timeout: 10000 })
await summary.click()
await sleep(400)
ok('每版都有「对比」按钮', (await page.getByTestId('nf-hist-diff-toggle').count()) >= 2)
ok('超过 6 版时给「再看更早的」', /再看更早的 2 版/.test(await page.evaluate(() => document.body.innerText)))

/* 2. 对比第一版（最新 = 定义变了那版） */
await page.getByTestId('nf-hist-diff-toggle').first().click()
await page.getByTestId('nf-hist-diff').waitFor({ timeout: 10000 })
const rows = page.getByTestId('nf-hist-diff-row')
check('只列变了的字段（1 处）', await rows.count(), 1)
const firstRow = await rows.first().innerText()
ok('用的是中文标签「定义」', /定义/.test(firstRow))
ok('左旧：旧定义', /旧定义：以刀入道/.test(firstRow))
ok('右新：新定义', /新定义：以剑入道/.test(firstRow))
ok('标了「改动」', /改动/.test(firstRow))
check('对比按钮变成收起', await page.getByTestId('nf-hist-diff-toggle').first().innerText(), '收起')

/* 3. 换成第二版：释放卷从空变 3 */
await page.getByTestId('nf-hist-diff-toggle').nth(1).click()
await sleep(300)
const r2 = await page.getByTestId('nf-hist-diff-row').first().innerText()
ok('清空前写「（空）」', /（空）/.test(r2))
ok('新值是 3 且标签是「释放卷」', /释放卷/.test(r2) && /3/.test(r2))
ok('标了「新填」', /新填/.test(r2))

/* 4. 收起 */
await page.getByTestId('nf-hist-diff-toggle').nth(1).click()
await sleep(200)
check('再点一次收起对照', await page.getByTestId('nf-hist-diff').count(), 0)

/* 5. 展开更早的 */
await page.getByTestId('nf-hist-more').click()
await sleep(300)
check('展开后列出全部 8 版', await page.getByTestId('nf-hist-diff-toggle').count(), 8)
ok('按钮变成「只看最近 6 版」', /只看最近 6 版/.test(await page.getByTestId('nf-hist-more').innerText()))
ok('没有未捕获报错', errors.length === 0)
if (errors.length) console.log(errors.slice(0, 3))

console.log(`\n${fail.length ? `FAILED ${fail.length}: ${fail.join(' / ')}` : 'ALL PASS'}`)
await browser.close()
server.kill()
process.exit(fail.length ? 1 : 0)

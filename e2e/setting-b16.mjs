/**
 * 设定页 · 第 5 批 U-5 回归：「从系列里带入」。
 *
 * 六件事：
 *   1. 入口在页头（只有同系列才出现来源）
 *   2. 面板写明「改这边不会改那边」
 *   3. 同名条目在来源里标「已有」且勾不动
 *   4. 带入后：新的一行、新 gid、指向这本书；势力关系的 id 锚没跟过来
 *   5. 撤销：一条不剩
 *   6. 没有系列时给去「系列」页的引导
 *
 * 跑法：先 npm run build，再 node e2e/setting-b16.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4200)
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
      const stores = ['projects', 'chapters', 'terms', 'factions', 'universes']
      const tx = db.transaction(stores, 'readwrite')
      const base = {
        genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费',
        targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      }
      // 同一个宇宙（universeId=7）
      tx.objectStore('universes').put({ id: 7, name: '长夜宇宙', note: '同一个世界观的几本书', createdAt: now, updatedAt: now })
      tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '长夜 · 第一部', universeId: 7, ...base })
      tx.objectStore('projects').put({ id: 2, gid: crypto.randomUUID(), title: '长夜 · 第二部', universeId: 7, ...base })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '正文。', status: 'draft',
        createdAt: now, updatedAt: now,
      })
      // 本书已有「青云宗」
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '青云宗', aliases: [], kind: '组织',
        definition: '本书的定义', note: '', revealVolume: 1, createdAt: now, updatedAt: now,
      })
      // 第二部：同名「青云宗」+ 新的「血刀门」
      tx.objectStore('terms').put({
        id: 2, gid: 'gid-src-qy', projectId: 2, name: '青云宗', aliases: ['青云'], kind: '组织',
        definition: '第二部的定义', note: '', revealVolume: 2, createdAt: now, updatedAt: now,
      })
      tx.objectStore('terms').put({
        id: 3, gid: 'gid-src-xd', projectId: 2, name: '血刀门', aliases: [], kind: '组织',
        definition: '杀手组织', note: '', revealVolume: 3, createdAt: now, updatedAt: now,
      })
      // 第二部的势力，带了指向第二部行号的锚
      tx.objectStore('factions').put({
        id: 1, gid: 'gid-src-ty', projectId: 2, name: '天音阁', type: '门派', ideology: '以音入道',
        stance: '中立', allies: [], enemies: [], alliesId: [3], enemiesId: [], note: '',
        revealVolume: 1, order: 1, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const readTerms = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const req = indexedDB.open('novel-forge')
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction(['terms', 'factions'], 'readonly')
          const out = { terms: [], fac: null }
          tx.objectStore('terms').getAll().onsuccess = (e) => {
            out.terms = e.target.result
              .filter((t) => t.projectId === 1)
              .map((t) => ({ name: t.name, gid: t.gid, def: t.definition }))
              .sort((a, b) => a.name.localeCompare(b.name))
          }
          tx.objectStore('factions').getAll().onsuccess = (e) => {
            const f = e.target.result.find((x) => x.projectId === 1 && x.name === '天音阁')
            out.fac = f ? { alliesId: f.alliesId ?? null, gid: f.gid } : null
          }
          tx.oncomplete = () => res(out)
        }
      }),
  )

await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-lib-open').waitFor({ timeout: 20000 })
await sleep(600)

/* 1. 入口 + 文案 */
await page.getByTestId('nf-lib-open').click()
await page.getByTestId('nf-lib-panel').waitFor({ timeout: 10000 })
const panel = await page.getByTestId('nf-lib-panel').innerText()
ok('写明「改这边不会改那边」', /改这边不会改那边/.test(panel))
ok('写明同名跳过', /同名/.test(panel))
check('来源书是第二部', (await page.getByTestId('nf-lib-source').inputValue()).length > 0, true)
const opts = await page.getByTestId('nf-lib-source').locator('option').allInnerTexts()
check('来源只列同系列的另一本', opts, ['长夜 · 第二部'])

/* 2. 同名条目标「已有」且勾不动 */
const items = page.getByTestId('nf-lib-item')
const n = await items.count()
ok('来源条目都列出来了（2 名词 + 1 势力 = 3）', n >= 3)
const qy = page.locator('[data-testid="nf-lib-item"][data-lib-table="terms"]').first()
const qyLabel = await qy.locator('..').innerText()
ok('「青云宗」标为已有', /已有/.test(qyLabel))
ok('「青云宗」勾不动', await qy.isDisabled())

/* 3. 带入 */
await page.locator('[data-testid="nf-lib-item"][data-lib-table="terms"]').nth(1).check()
await page.locator('[data-testid="nf-lib-item"][data-lib-table="factions"]').first().check()
await page.getByTestId('nf-lib-run').click()
await sleep(1500)
const after = await readTerms()
// 断言不依赖中文排序顺序（Windows 中文 locale 与 Linux runner 排序可能翻转）：按名字取值、集合比较
check('本书名词变成两条', after.terms.map((t) => t.name).sort(), ['青云宗', '血刀门'].sort())
const xdAfter = after.terms.find((t) => t.name === '血刀门')
ok('带过来的是新 gid', !!xdAfter && xdAfter.gid !== 'gid-src-xd')
const qyAfter = after.terms.find((t) => t.name === '青云宗')
check('本书同名条目的定义没被覆盖', qyAfter?.def, '本书的定义')
ok('势力也带过来了', !!after.fac)
ok('势力关系的锚没跟过来', after.fac?.alliesId == null)
ok('势力也是新 gid', after.fac?.gid !== 'gid-src-ty')
ok('面板关掉了', (await page.getByTestId('nf-lib-panel').count()) === 0)

/* 4. 撤销 */
const body = await page.evaluate(() => document.body.innerText)
ok('给了撤销入口', /撤销/.test(body))
await page.getByRole('button', { name: '撤销' }).first().click()
await sleep(1500)
const back = await readTerms()
check('撤销后只剩本书原来那条', back.terms.map((t) => t.name).sort(), ['青云宗'].sort())
check('撤销后势力也退了', back.fac, null)

/* 5. 没有系列时的引导 */
await page.evaluate(
  () =>
    new Promise((res) => {
      const req = indexedDB.open('novel-forge')
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction(['projects'], 'readwrite')
        tx.objectStore('projects').get(1).onsuccess = (e) => {
          const p = e.target.result
          delete p.universeId
          tx.objectStore('projects').put(p)
        }
        tx.oncomplete = res
      }
    }),
)
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-lib-open').waitFor({ timeout: 20000 })
await page.getByTestId('nf-lib-open').click()
await page.getByTestId('nf-lib-panel').waitFor({ timeout: 10000 })
await sleep(900)
const empty = await page.getByTestId('nf-lib-panel').innerText()
ok('没系列时给引导', /系列/.test(empty) && /#|宇宙|挂进/.test(empty))
ok('没系列时不能点带入', await page.getByTestId('nf-lib-run').isDisabled())
ok('没有未捕获报错', errors.length === 0)
if (errors.length) console.log(errors.slice(0, 5))

console.log(`\n${fail.length ? `FAILED ${fail.length}: ${fail.join(' / ')}` : 'ALL PASS'}`)
await browser.close()
server.kill()
process.exit(fail.length ? 1 : 0)

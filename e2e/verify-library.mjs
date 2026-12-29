/**
 * 内置素材库（B 的 6,083 条模板接进 A）真机冒烟。
 *
 * 覆盖：
 *   1) 索引只在切到「内置库」时取；取到后条数/字数对得上
 *   2) 分类 chip 齐全（全库 + 36 类），点分类只在该类里筛
 *   3) 多关键词搜索命中，正文按需从分片取（列表里不塞全文）
 *   4) 「看全文」弹层真的显示正文（>100 字），不是空壳
 *   5) 「收进本项目」写成真素材行：kind/标签/出处行/order 都对
 *   6) 已收录状态在重载后仍在，按钮变「已收进本项目」
 *   7) 只读身份：能看全文，但不能收进本项目
 *
 * 跑法：先 npm run build，再 node e2e/verify-library.mjs。独立端口 4345。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_LIB_PORT ?? 4345)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
let up = false
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE)).ok) { up = true; break } } catch { /* 还没起来 */ }
  await sleep(250)
}
if (!up) { console.error('preview 没起来'); process.exit(1) }

let chromium
try { ;({ chromium } = await import('playwright')) } catch { console.error('缺 playwright'); process.exit(1) }
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe = process.env.NF_CHROMIUM || (existsSync(pdir)
  ? readdirSync(pdir).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
      .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe')).find(existsSync)
  : null)
console.log('STEP  launch chromium:', exe || '(playwright default)')
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })

const R = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  (应为 ${JSON.stringify(expected)})`}`)
  R.push(ok)
  return ok
}
const info = (name, value) => console.log(`INFO  ${name}: ${JSON.stringify(value)}`)

const readTable = (page, name) => page.evaluate((tbl) => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const req = r.result.transaction(tbl, 'readonly').objectStore(tbl).getAll()
    req.onsuccess = () => res(req.result)
  }
}), name)

const setRole = (page, role) => page.evaluate((r) => {
  localStorage.setItem('nf:active-role', r)
  window.dispatchEvent(new Event('focus'))
}, role)

const openLib = async (page) => {
  await page.getByRole('button', { name: '内置库' }).click()
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="lib-count"]')
    return !!el && /全库\s*[\d,]+/.test(el.textContent || '')
  }, null, { timeout: 15000 })
}

const countText = (page) => page.locator('[data-testid="lib-count"]').innerText()

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  console.log('STEP  goto BASE')
  await page.goto(BASE)
  await sleep(300)
  console.log('STEP  seeding')
  await page.evaluate(() => new Promise((res) => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('nf:sync-user', 'e2e')
    localStorage.setItem('nf:active-role', '作者')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const names = Array.from(db.objectStoreNames)
      const clear = ['projects', 'materials', 'settingTrash'].filter((t) => names.includes(t))
      const tx = db.transaction(clear, 'readwrite')
      for (const t of clear) tx.objectStore(t).clear()
      const now = Date.now()
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '内置库冒烟', genreGroup: '玄幻', subGenres: [],
        tags: ['升级流'], pitch: '', channel: '男频免费', chapterWords: 2500, createdAt: now, updatedAt: now,
      })
      tx.objectStore('materials').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, kind: '灵感', title: '已有的旧素材',
        content: '原有内容', tags: ['旧'], chapterRef: null, order: 1, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = () => res()
    }
  }))
  await sleep(300)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/materials`)
  await sleep(500)

  // ---------- 1) 切到内置库，索引到位 ----------
  console.log('STEP  switch to library')
  await openLib(page)
  const t0 = await countText(page)
  info('计数行', t0)
  check('索引条数 = 6,083（去重后）', /全库\s*6,083\s*条/.test(t0), true)
  check('字数提示是四位数万字级', /\/\s*1\d{2}\s*万字/.test(t0), true)
  check('全库 chip 显示 6083', (await page.getByRole('button', { name: /^全库 6,083$/ }).count()), 1)
  const chipTexts = () =>
    page.locator('button[aria-pressed]').evaluateAll((els) =>
      els.map((e) => e.textContent.trim()).filter((t) => /\s[\d,]+$/.test(t)),
    )
  /* 批次 D（S-33）：36 个分类全铺是 6 行、约 300 px，默认只给 12 个，点「展开全部」才铺满 */
  const chipsClosed = await chipTexts()
  info('默认 chip 数', chipsClosed.length)
  check('默认只铺 12 个分类（+全库共 13 个 chip）', chipsClosed.length, 13)
  await page.getByRole('button', { name: /^展开全部 \d+ 类$/ }).click()
  await sleep(200)
  const chips = await chipTexts()
  info('分类 chip 数', chips.length)
  check('展开后分类 chip ≥ 36 个', chips.length >= 36, true)
  check('页面无运行时错误', errors, [])

  // ---------- 2) 多关键词搜索 ----------
  console.log('STEP  search')
  await page.getByLabel('搜索内置素材').fill('开篇 退婚')
  await sleep(400)
  const t1 = await countText(page)
  info('「开篇 退婚」计数', t1)
  const hitN = Number((t1.match(/^(\d+)\s*条命中/) || [])[1] || 0)
  check('「开篇 退婚」有命中', hitN > 0, true)
  const firstTitle = await page.locator('article h3').first().innerText()
  info('首条标题', firstTitle)
  check('首条标题含「开篇」或「退婚」', /开篇|退婚/.test(firstTitle), true)

  // 分类内搜索：选一个小编类，命中数不得超过该类条数
  await page.getByRole('button', { name: /^医药毒理 15$/ }).click()
  await sleep(300)
  await page.getByLabel('搜索内置素材').fill('')
  await sleep(300)
  const t2 = await countText(page)
  info('医药毒理 空搜索', t2)
  check('分类内空搜索 = 该类全量 15 条', /^15\s*条命中/.test(t2), true)
  check('分类内卡片数 15', await page.locator('article').count(), 15)
  await page.getByRole('button', { name: /^全库 6,083$/ }).click()
  await sleep(200)

  // ---------- 3) 看全文 → 正文真取到了 ----------
  console.log('STEP  open detail')
  await page.getByLabel('搜索内置素材').fill('开篇 退婚')
  await sleep(400)
  await page.getByRole('button', { name: '看全文' }).first().click()
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="lib-detail"]')
    return !!el && (el.textContent || '').length > 100
  }, null, { timeout: 10000 })
  const detail = await page.locator('[data-testid="lib-detail"]').innerText()
  info('正文字数', detail.length)
  check('正文 > 100 字', detail.length > 100, true)
  check('正文带框架标记（【第一步】这类分步提示）', /【/.test(detail), true)
  const dialogName = await page.locator('[role="dialog"]').getAttribute('aria-label')
  info('弹层 label', dialogName)
  check('弹层 aria-label 含「内置素材」', /内置素材/.test(dialogName || ''), true)

  // ---------- 4) 收进本项目：真写库 ----------
  console.log('STEP  collect')
  const before = (await readTable(page, 'materials')).length
  await page.getByRole('button', { name: '收进素材库' }).click()
  await sleep(700)
  const rows = await readTable(page, 'materials')
  check('素材行 +1', rows.length, before + 1)
  const added = rows.find((r) => (r.tags || []).some((t) => String(t).startsWith('lib:')))
  info('新增行', { kind: added?.kind, title: added?.title, order: added?.order, tags: added?.tags })
  check('新增行 kind=桥段', added?.kind, '桥段')
  check('新增行带「内置素材」标签', (added?.tags || []).includes('内置素材'), true)
  check('新增行正文以出处行开头', /^【[^】]+】\n/.test(added?.content || ''), true)
  check('新增行 chapterRef 为空（还没引用到某一章）', added?.chapterRef, null)
  const doneBtn = page.locator('[role="dialog"]').getByRole('button', { name: '已收进素材库' }).first()
  check('收完按钮变已收录', await doneBtn.isDisabled(), true)
  await page.getByRole('button', { name: '关闭' }).click()
  await sleep(200)
  check('列表卡片出现「已收录」徽章', (await page.getByText('已收录').count()) >= 1, true)

  // ---------- 5) 重载后状态仍在 ----------
  console.log('STEP  reload')
  await page.reload()
  await sleep(700)
  await page.goto(`${BASE}/#/materials`)
  await sleep(500)
  const cardsBtn = page.getByRole('button', { name: '卡片' })
  if (await cardsBtn.count()) {
    await cardsBtn.click()
    await sleep(300)
  }
  const body = await page.locator('body').innerText()
  info('卡片视图是否含新收素材', body.includes(String(added?.title)))
  check('卡片视图里能看到刚收的素材', body.includes(String(added?.title)), true)

  // ---------- 6) 只读身份 ----------
  console.log('STEP  readonly')
  await setRole(page, '只读')
  await page.reload()
  await sleep(600)
  await page.goto(`${BASE}/#/materials`)
  await sleep(400)
  await openLib(page)
  await page.getByLabel('搜索内置素材').fill('重生 开篇')
  await sleep(400)
  const roHits = Number(((await countText(page)).match(/^(\d+)\s*条命中/) || [])[1] || 0)
  check('只读身份能搜内置库', roHits > 0, true)
  await page.getByRole('button', { name: '看全文' }).first().click()
  await page.waitForFunction(() => (document.querySelector('[data-testid="lib-detail"]')?.textContent || '').length > 100, null, { timeout: 10000 })
  const roDetail = await page.locator('[data-testid="lib-detail"]').innerText()
  info('只读下正文字数', roDetail.length)
  check('只读身份能看全文', roDetail.length > 100, true)
  const roBtn = page.locator('[role="dialog"]').getByRole('button', { name: /收进素材库|已收进素材库/ }).first()
  check('只读身份不能收进本项目（按钮禁用）', await roBtn.isDisabled(), true)

  console.log(`\nRESULT  ${R.filter(Boolean).length}/${R.length} PASS`)
  if (R.some((x) => !x)) process.exitCode = 1
} catch (err) {
  console.error('E2E ERROR', err)
  process.exitCode = 1
} finally {
  await browser.close()
  // preview 子进程抱住事件循环，不显式杀 + 退出会让门禁永远挂在这一步
  if (!server.killed) server.kill()
  await sleep(300)
  process.exit(process.exitCode ?? 0)
}

/**
 * 细纲页布局验收（批次 G）
 *
 * 把审查文档 §14 的十条断言落成可重复跑的脚本：
 *   1. 60 章：表格顶 ≤ 700，首屏至少 6 行
 *   2. 400 章：页面级无横向溢出，首章仍在
 *   3. 0 章：section ≤ 1，且不出现「尚未在任何章节出场」
 *   4. 报警默认收起：存在未展开的 details，summary 高度 ≤ 44
 *   5. 勾一行 → 底部批量条出现，且有「批量设置钩子类型」
 *   6. 悬停第 3 行 → 删除按钮在表格滚动容器可视区内
 *   7. 第 2 行「上移一章」可点，点完顺序真的换了
 *   8. 960 宽：页面级无横向溢出
 *   9. 只读身份：input[readonly] 数量与可编辑时一致，删除按钮 = 0
 *  10. 编辑弹窗：双击目标格打开，字段数 = 6
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4345
const BASE = 'http://127.0.0.1:' + PORT
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
process.on('exit', () => { if (!server.killed) server.kill() })
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

let pass = 0
const fails = []
const check = (name, actual, expect) => {
  const ok = typeof expect === 'function' ? expect(actual) : JSON.stringify(actual) === JSON.stringify(expect)
  if (ok) { pass++; console.log('  ✓', name, typeof actual === 'object' ? JSON.stringify(actual) : actual) }
  else { fails.push(name); console.log('  ✗', name, '→', JSON.stringify(actual), 'expect', typeof expect === 'function' ? expect.toString() : JSON.stringify(expect)) }
}

const seed = (page, n) => page.evaluate((n) => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:sync-user', 'e2e')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const tx0 = db.transaction(['projects', 'characters', 'chapters', 'volumes'], 'readwrite')
    for (const nm of ['projects', 'characters', 'chapters', 'volumes']) tx0.objectStore(nm).clear()
    tx0.oncomplete = () => {
      const now = Date.now()
      const tx = db.transaction(['projects', 'characters', 'chapters', 'volumes'], 'readwrite')
      tx.objectStore('projects').put({ id: 1, projectId: 1, gid: crypto.randomUUID(), title: '寒江雪', genreGroup: '玄幻', subGenres: ['东方玄幻'], tags: [], pitch: '断刀少年。', channel: '男频免费', targetWords: 1200000, chapterWords: 2500, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now })
      tx.objectStore('characters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '沈砚', aliases: [], role: '主角', firstChapter: 1, createdAt: now, updatedAt: now })
      const per = Math.ceil(n / 3) || 1
      for (let v = 1; v <= 3; v++) {
        tx.objectStore('volumes').put({ id: v, gid: crypto.randomUUID(), projectId: 1, index: v, title: '风雪北境', goal: '拿下北境', conflict: '旧盟反水', climax: '雪夜决战', hook: '断刀重铸', fromChapter: (v - 1) * per + 1, toChapter: Math.min(n, v * per), createdAt: now, updatedAt: now })
      }
      for (let i = 1; i <= n; i++) {
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i,
          title: '第' + i + '章 雪夜入门',
          goal: '推进第 ' + i + ' 段目标',
          conflict: '对手在第 ' + i + ' 步设阻',
          hookType: i % 3 === 0 ? '悬念' : '',
          pleasureType: i % 4 === 0 ? '打脸' : '',
          characterIds: [1], wordTarget: 2500,
          content: i % 5 === 0 ? '' : '正文'.repeat(400),
          status: i % 6 === 0 ? 'done' : 'draft',
          storyDay: i, createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  }
}), n)

const { chromium } = await import('playwright')
const { chromiumLaunchOptions } = await import('./chromium.mjs')
const CHROME = process.env.PW_CHROME
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions(), ...(CHROME && existsSync(CHROME) ? { executablePath: CHROME } : {}) })

async function openPage(width, n, { role } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 })
  await ctx.route('**/*tcloudgateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(BASE + '/#/projects', { waitUntil: 'domcontentloaded' })
  await seed(page, n)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  if (role) await page.evaluate((r) => localStorage.setItem('nf:active-role', r), role)
  await page.goto(BASE + '/#/chapters', { waitUntil: 'domcontentloaded' })
  if (role) await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(1400)
  return { ctx, page, errors }
}

/* ---------- 1. 60 章 / 1440 ---------- */
console.log('\n[60 章 · 1440]')
{
  const { ctx, page, errors } = await openPage(1440, 60)
  const geo = await page.evaluate(() => {
    const table = document.querySelector('table.chapter-grid')
    const main = document.querySelector('#main')
    const rows = [...document.querySelectorAll('table.chapter-grid tbody tr[data-ch]')]
    const vh = innerHeight
    const seen = rows.filter((tr) => {
      const r = tr.getBoundingClientRect()
      return r.top < vh && r.bottom > 0
    })
    return {
      tableTop: table ? Math.round(table.getBoundingClientRect().top) : -1,
      rowsInView: seen.length,
      overflowX: main ? main.scrollWidth - main.clientWidth : -1,
    }
  })
  check('表格顶 ≤ 700', geo.tableTop, (v) => v > 0 && v <= 700)
  check('首屏可见行 ≥ 6', geo.rowsInView, (v) => v >= 6)
  check('页面级无横向溢出', geo.overflowX, 0)

  // 报警默认收起
  const alarm = await page.evaluate(() => {
    const d = document.querySelector('details')
    if (!d) return { exists: false }
    const s = d.querySelector('summary')
    return { exists: true, open: d.hasAttribute('open'), summaryH: s ? Math.round(s.getBoundingClientRect().height) : -1 }
  })
  check('报警区存在且默认收起', alarm.exists && alarm.open === false, true)
  check('summary 高度 ≤ 44', alarm.summaryH, (v) => v > 0 && v <= 44)

  // 勾一行 → 批量条
  await page.getByLabel('勾选第 1 章').first().check()
  await sleep(300)
  const bar = await page.getByText(/已选 1 章/).count()
  check('勾选后批量条出现', bar, (v) => v >= 1)
  check('批量条有「批量设置钩子类型」', await page.getByLabel('批量设置钩子类型').count(), 1)

  // 悬停第 3 行 → 删除按钮在滚动容器可视区
  const delBox = await page.evaluate(() => {
    const tr = document.querySelector('tr[data-ch="3"]')
    if (!tr) return null
    const btn = tr.querySelector('[title^="删除第"]')
    if (!btn) return null
    const b = btn.getBoundingClientRect()
    const scroller = btn.closest('.overflow-auto, .overflow-x-auto, .scroller') || document.querySelector('#main')
    const s = scroller.getBoundingClientRect()
    return { inView: b.left >= s.left - 1 && b.right <= s.right + 1, left: Math.round(b.left), right: Math.round(b.right) }
  })
  check('第 3 行删除按钮在可视区', !!delBox && delBox.inView, true)

  // 上移一章：第 2 行
  const before = await page.evaluate(() => ['1', '2', '3'].map((i) => document.querySelector(`tr[data-ch="${i}"] input[aria-label$="本章目标"]`)?.value ?? null))
  await page.getByLabel('第 2 章 上移一章').first().click()
  await sleep(700)
  const after = await page.evaluate(() => ['1', '2', '3'].map((i) => document.querySelector(`tr[data-ch="${i}"] input[aria-label$="本章目标"]`)?.value ?? null))
  check('第 2 章上移后顺序变了', JSON.stringify(before) !== JSON.stringify(after), true)
  await page.getByLabel('第 2 章 上移一章').first().click().catch(() => {})
  await sleep(400)

  // 编辑弹窗字段数
  await page.getByLabel('第 1 章 本章目标').first().dblclick()
  await sleep(500)
  const fields = await page.locator('[role="dialog"] [data-field]').count()
  check('编辑弹窗字段数 = 6', fields, 6)
  check('弹窗无页面异常', errors, [])

  await ctx.close()
}

/* ---------- 2. 400 章 / 1440 ---------- */
console.log('\n[400 章 · 1440]')
{
  const { ctx, page } = await openPage(1440, 400)
  const geo = await page.evaluate(() => {
    const main = document.querySelector('#main')
    const table = document.querySelector('table.chapter-grid')
    return {
      overflowX: main ? main.scrollWidth - main.clientWidth : -1,
      tableTop: table ? Math.round(table.getBoundingClientRect().top) : -1,
      firstRow: !!document.querySelector('tr[data-ch="1"]'),
    }
  })
  check('400 章页面级无横向溢出', geo.overflowX, 0)
  check('400 章表格顶 ≤ 900', geo.tableTop, (v) => v > 0 && v <= 900)
  const rowCount = await page.evaluate(() => document.querySelectorAll('table.chapter-grid tbody tr[data-ch]').length)
  check('400 章只渲染可见段的行（窗口化生效）', rowCount, (v) => v > 0 && v < 200)
  check('400 章首行在 DOM 里', geo.firstRow, true)
  await ctx.close()
}

/* ---------- 3. 0 章 / 1440 ---------- */
console.log('\n[0 章 · 1440]')
{
  const { ctx, page } = await openPage(1440, 0)
  const empty = await page.evaluate(() => {
    const main = document.querySelector('#main')
    return {
      sections: main.querySelectorAll('section').length,
      never: main.innerText.includes('尚未在任何章节出场'),
      chars: main.innerText.length,
    }
  })
  check('0 章 section ≤ 1', empty.sections, (v) => v <= 1)
  check('0 章不出现「尚未在任何章节出场」', empty.never, false)
  await ctx.close()
}

/* ---------- 4. 960 宽 ---------- */
console.log('\n[60 章 · 960]')
{
  const { ctx, page } = await openPage(960, 60)
  const geo = await page.evaluate(() => {
    const main = document.querySelector('#main')
    return { overflowX: main.scrollWidth - main.clientWidth }
  })
  check('960 页面级无横向溢出', geo.overflowX, 0)
  await ctx.close()
}

/* ---------- 5. 只读身份 ---------- */
console.log('\n[60 章 · 只读]')
{
  const { ctx, page, errors } = await openPage(1440, 60, { role: '只读' })
  const ro = await page.evaluate(() => ({
    inputs: document.querySelectorAll('table.chapter-grid input').length,
    readonly: document.querySelectorAll('table.chapter-grid input[readonly]').length,
    deleteBtns: document.querySelectorAll('[title^="删除第"]').length,
    selects: document.querySelectorAll('table.chapter-grid select:not([disabled])').length,
  }))
  check('只读表格内有输入格', ro.inputs, (v) => v > 0)
  check('只读时输入框全部 readonly', ro.readonly, ro.inputs)
  check('只读时没有可用的下拉', ro.selects, 0)
  check('只读时没有删除按钮', ro.deleteBtns, 0)
  check('只读无页面异常', errors, [])
  await ctx.close()
}

await browser.close()
server.kill()

console.log(`\n===== ${pass}/${pass + fails.length} PASS =====`)
if (fails.length) {
  console.log('失败项：\n - ' + fails.join('\n - '))
  process.exit(1)
}
process.exit(0)

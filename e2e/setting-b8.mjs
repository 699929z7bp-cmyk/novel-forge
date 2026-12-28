/**
 * 设定页 · 第 1 批回归（B8）：列表高度上限 + 选中行滚进可视区。
 *
 * 审查实测（1280×840、45 条名词）：列表卡片 1475px 起、2528px 高，
 * 选中第 45 条时它在 3943–3999px，`listScrollTop` 恒 0 —— 右栏展开了，左列看不见那条。
 * 这脚本守两件事：
 *   P0-1  最小窗口 960×620 下，列表有自己的高度上限、内部滚动，整页不被拉到 2500px
 *   P0-2  不管从哪儿选中（地址栏 id / 键盘 ↓），选中行一定在列表可视区内
 *
 * 跑法：先 npm run build，再 node e2e/setting-b8.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4188)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}
const note = (name, actual) => console.log(`INFO  ${name}: ${JSON.stringify(actual)}`)

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const TERMS = 45

/** 种子：1 个项目 + 45 条名词（id 1..45），够把列表撑出内滚 */
async function open({ width = 960, height = 620 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(async (terms) => {
    localStorage.setItem('nf:theme', 'light')
    localStorage.setItem('nf:sync-token', 's-fake-token')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const now = Date.now()
        const tx = db.transaction(['projects', 'characters', 'terms'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '四十五条',
          genreGroup: '玄幻',
          subGenres: [],
          tags: [],
          pitch: '',
          channel: '男频免费',
          targetWords: 600000,
          chapterWords: 2000,
          dailyWords: 4000,
          stockWords: 0,
          startDate: '2026-01-01',
          createdAt: now,
          updatedAt: now,
        })
        tx.objectStore('characters').put({
          id: 1,
          gid: crypto.randomUUID(),
          projectId: 1,
          name: '沈砚',
          aliases: [],
          role: '主角',
          appearance: '',
          personality: '',
          want: '',
          obstacle: '',
          relationCurve: '—',
          catchphrase: '',
          keepsake: '',
          faction: '',
          arc: '',
          firstChapter: 1,
          createdAt: now,
          updatedAt: now,
        })
        for (let i = 1; i <= terms; i++) {
          tx.objectStore('terms').put({
            id: i,
            gid: crypto.randomUUID(),
            projectId: 1,
            name: `词条${String(i).padStart(2, '0')}`,
            type: '概念',
            definition: `第 ${i} 条的解释，写长一点好让列表行有正常高度。`,
            aliases: [],
            note: '',
            firstChapter: 1,
            createdAt: now,
            updatedAt: now,
          })
        }
        tx.oncomplete = res
      }
    })
  }, TERMS)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  return { ctx, page, errors }
}

const rows = (page) => page.locator('[role="listbox"] [role="option"]')

/** 列表自身与整页的几何 */
const geo = (page) =>
  page.evaluate(() => {
    const box = document.querySelector('[role="listbox"]')
    const card = box?.closest('div[class*="rounded"]')
    const br = box?.getBoundingClientRect()
    const cr = card?.getBoundingClientRect()
    return {
      listClientH: box?.clientHeight ?? 0,
      listScrollH: box?.scrollHeight ?? 0,
      listScrollTop: Math.round(box?.scrollTop ?? 0),
      listTop: br ? Math.round(br.top) : 0,
      listBottom: br ? Math.round(br.bottom) : 0,
      cardH: cr ? Math.round(cr.height) : 0,
      docH: document.documentElement.scrollHeight,
      vh: window.innerHeight,
    }
  })

/** 某一行是否完整落在列表可视区内 */
const rowInside = (page, id) =>
  page.evaluate((rowId) => {
    const box = document.querySelector('[role="listbox"]')
    const row = box?.querySelector(`[data-row-id="${rowId}"]`)
    if (!box || !row) return null
    const b = box.getBoundingClientRect()
    const r = row.getBoundingClientRect()
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), boxTop: Math.round(b.top), boxBottom: Math.round(b.bottom) }
  }, id)

/* ---------------- 960×620：P0-1 列表内滚 ---------------- */
{
  const { ctx, page, errors } = await open({ width: 960, height: 620 })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await rows(page).first().waitFor({ timeout: 15000 })
  await sleep(500)

  const g = await geo(page)
  note('960×620 几何', g)
  check('960：列表卡片高度不超过视口（不再按内容撑到 2500px）', g.cardH <= 620, true)
  check('960：列表自己滚（内容高度 > 可视高度）', g.listScrollH > g.listClientH, true)
  check('960：整页高度没有因 45 条被拉到 3 屏以上', g.docH < 620 * 3, true)

  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }))
  check('960：没有横向溢出', overflow.doc <= 1 && overflow.body <= 1, true)

  /* 0.4.0 去掉断点后，设定工作台在 960 也是并排两栏（SettingWorkbench 注释：
     960 里详情约 390px，够放单列表单）。钉住「并排、列表 280–340、详情 ≥340」，
     至于选行后详情要进视口，下面那条继续管。 */
  const cols = await page.evaluate(() => {
    const list = document.querySelector('[role="listbox"]')
    const listCard = list?.closest('div[class*="rounded"]')
    const field = document.querySelector('[data-setting-field]')
    const detail = field?.closest('div[class*="rounded"]')
    const box = (el) => {
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { x: Math.round(b.left), y: Math.round(b.top + window.scrollY), w: Math.round(b.width) }
    }
    const tabs = document.querySelector('[role="tablist"]')
    return { list: box(listCard), detail: box(detail), tabs: box(tabs) }
  })
  note('960 两栏', cols)
  check('960：列表与详情并排', !!cols.list && !!cols.detail && cols.detail.x > cols.list.x, true)
  check('960：列表列宽 280–340', !!cols.list && cols.list.w >= 280 && cols.list.w <= 340, true)
  check('960：详情列宽 ≥340（单列表单够用）', !!cols.detail && cols.detail.w >= 340, true)
  check('960：分区导航是一张横排卡片，把 168px 让给内容', !!cols.tabs && cols.tabs.w > 400, true)
  check('960：分区导航在首屏内（< 600px）', !!cols.tabs && cols.tabs.y < 600, true)

  /* 选完一行，详情要自己在视线里 —— 并排时也不许选完还要手动找 */
  await rows(page).first().click()
  await sleep(700)
  const after = await page.evaluate(() => {
    const field = document.querySelector('[data-setting-field]')
    const r = field?.getBoundingClientRect()
    return { top: r ? Math.round(r.top) : null, scrollY: Math.round(window.scrollY) }
  })
  note('960 选行后', after)
  check('960：选完一条，详情已滚进视口（字段 top 在 0~620 之间）', after.top != null && after.top >= 0 && after.top <= 620, true)
  check('960：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 960×620：P0-2 地址栏带 id 进来，那行要在可视区 ---------------- */
{
  const { ctx, page, errors } = await open({ width: 960, height: 620 })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}&id=45`, { waitUntil: 'domcontentloaded' })
  await rows(page).first().waitFor({ timeout: 15000 })
  await sleep(600)

  const pos = await rowInside(page, 45)
  note('id=45 的行位置', pos)
  check('960：带 id=45 进入，列表真的滚了（scrollTop > 0）', (await geo(page)).listScrollTop > 0, true)
  check(
    '960：选中第 45 条落在列表可视区内',
    !!pos && pos.top >= pos.boxTop - 1 && pos.bottom <= pos.boxBottom + 1,
    true,
  )
  check('960：详情栏也跟着展开（不是列表动了右栏空着）', await page.locator('[data-setting-field]').first().isVisible(), true)
  check('960：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 960×620：P0-2 键盘 ↓ 连按到底，仍在可视区 ---------------- */
{
  const { ctx, page, errors } = await open({ width: 960, height: 620 })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await rows(page).first().waitFor({ timeout: 15000 })
  await sleep(400)

  // 键盘走的是 listbox 上的 onKeyDown（行本身不可聚焦），点第一行让它拿到焦点
  await rows(page).first().click()
  await sleep(200)
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('ArrowDown')
    await sleep(40)
  }
  await sleep(300)
  const active = await page.evaluate(() => {
    const row = document.querySelector('[role="listbox"] [aria-selected="true"]')
    if (!row) return null
    return { id: Number(row.getAttribute('data-row-id')) }
  })
  note('键盘 ↓×20 后选中行', active)
  const pos = active ? await rowInside(page, active.id) : null
  check('960：键盘 ↓ 真的在换选中项（不是按了没反应）', !!active && active.id > 1, true)
  check(
    '960：键盘 ↓ 走到第 20 行以后，该行仍在列表可视区（不会走到屏幕外）',
    !!pos && pos.top >= pos.boxTop - 1 && pos.bottom <= pos.boxBottom + 1,
    true,
  )
  check('960：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- 1440×900：同一份数据，列表仍然内滚（不回归） ---------------- */
{
  const { ctx, page, errors } = await open({ width: 1440, height: 900 })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await rows(page).first().waitFor({ timeout: 15000 })
  await sleep(400)
  const g = await geo(page)
  note('1440×900 几何', g)
  check('1440：列表仍在视口内，自己滚', g.listScrollH > g.listClientH && g.cardH <= 900, true)
  check('1440：工作台也在首屏内（诊断默认收起后）', g.listTop < 900, true)
  check('1440：无页面异常', errors, [])
  await ctx.close()
}

await browser.close()
server.kill()

console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)

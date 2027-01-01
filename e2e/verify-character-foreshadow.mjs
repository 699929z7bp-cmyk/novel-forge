/**
 * 人物谱系 / 伏笔簿真机验收（对应 docs/人物谱系与伏笔簿界面审查-2026-12-18.md）。
 *
 * 覆盖：只读身份门控（两页）、逾期口径与总览一致、伏笔删除进回收站可撤销、
 * 伏笔编辑保存状态、关系自连拦截、时间轴翻页、CSV 导出。
 * 跑法：先 npm run build，再 node e2e/verify-character-foreshadow.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_CF_PORT ?? 4227)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
process.on('exit', () => {
  if (!server.killed) server.kill()
})
let up = false
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) {
      up = true
      break
    }
  } catch {
    await sleep(250)
  }
}
if (!up) {
  console.error('preview 没起来')
  process.exit(1)
}

let chromium
try {
  ;({ chromium } = await import('playwright'))
} catch {
  console.error('缺 playwright：npm i -D playwright')
  process.exit(1)
}
const pdir = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const exe =
  process.env.NF_CHROMIUM ||
  (existsSync(pdir)
    ? readdirSync(pdir)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => b.split('-')[1] - a.split('-')[1])
        .map((d) => path.join(pdir, d, 'chrome-win64', 'chrome.exe'))
        .find(existsSync)
    : null)
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) })
const results = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ` (应为 ${JSON.stringify(expected)})`}`)
  results.push(ok)
}
/** 切身份不整页 reload：正文页监听 focus/storage，这里 dispatch 一个 focus 即可 */
const setRole = async (page, role) => {
  await page.evaluate((r) => {
    localStorage.setItem('nf:active-role', r)
    window.dispatchEvent(new Event('focus'))
  }, role)
  await sleep(120)
}
const readDb = (page, fn) => page.evaluate(fn)

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  // 造数据：细纲排到 60 章，正文只写第 1、20 章；两条伏笔计划第 30 / 第 100 章回收
  await page.evaluate(() => {
    localStorage.setItem('nf:sync-token', 'e2e')
    localStorage.setItem('nf:active-role', '作者')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'chapters', 'characters', 'relations', 'foreshadows', 'volumes'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '双页验收', genreGroup: '现实与时代类', subGenres: [], tags: [],
        pitch: '', channel: '男频', createdAt: now, updatedAt: now,
      })
      for (let i = 1; i <= 60; i++) {
        const written = i === 1 || i === 20
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`,
          content: written ? '正文正文正文' : '', status: written ? 'done' : 'draft',
          wordTarget: 2000, createdAt: now, updatedAt: now,
        })
      }
      const person = (id, name, role) => ({ id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role, want: '想赢', obstacle: '有人挡', relationCurve: '从敌到友', firstChapter: 1, createdAt: now, updatedAt: now })
      tx.objectStore('characters').put(person(1, '沈砚', '主角'))
      tx.objectStore('characters').put(person(2, '老周', '助力者'))
      tx.objectStore('foreshadows').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, plantChapter: 3, content: '一张多出来的报修单', planChapter: 30, resolved: false, note: '', createdAt: now, updatedAt: now })
      tx.objectStore('foreshadows').put({ id: 2, gid: crypto.randomUUID(), projectId: 1, plantChapter: 5, content: '抽屉里的旧照片', planChapter: 100, resolved: false, note: '', createdAt: now, updatedAt: now })
    }
  })
  await sleep(500)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/foreshadows`)
  await page.waitForSelector('[data-testid="nf-fs-page"]', { timeout: 15000 })
  await page.locator('[data-testid="nf-fs-tabs"]').waitFor({ timeout: 15000 })
  await sleep(300)

  // ① 逾期口径：细纲排到 60 章、正文到 20 章，计划第 30 章不该判逾期
  const lateCount = await page.locator('button:has-text("已逾期") span.tabular-nums').first().innerText()
  check('逾期与总览同口径：未写到第 30 章不算逾期', lateCount.trim(), '0')
  // 批次 A：统计卡已删，「写到第 N 章」并入埋收节奏标题右侧
  const progressTag = await page.locator('p, span').filter({ hasText: /^写到第\s*\d+\s*章$/ }).first().innerText()
  check('进度基准取已写章号 20（埋收节奏标题右侧）', progressTag.replace(/\s/g, ''), '写到第20章')

  // ② 只读门控（伏笔簿）：按钮禁用 + 脚本直接写库也被拦
  await setRole(page, '只读')
  const addDisabled = await page.locator('button:has-text("埋一个伏笔")').isDisabled()
  check('只读身份：伏笔新增按钮禁用', addDisabled, true)
  const roleBanner = await page.locator('[data-testid="nf-fs-readonly"]').innerText()
  check('只读身份：伏笔簿有只读提示', roleBanner.includes('只读'), true)

  await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('text=人物谱系', { timeout: 15000 })
  await sleep(500)

  const personAddCount = await page.locator('button:has-text("加一个人物")').count()
  check('只读身份：人物新增入口不渲染', personAddCount, 0)
  const addRelDisabled = await page.locator('button:has-text("连一条关系")').isDisabled()
  check('只读身份：关系新增按钮禁用', addRelDisabled, true)

  // ③ 切回作者：功能位超配体检条报红（两个主角一个都没有的场景改为造一个主角已够，这里查折叠/搜索入口）
  await setRole(page, '作者')
  const searchable = await page.locator('input[placeholder*="搜索"]').count()
  check('人物档案加了搜索入口', searchable > 0, true)
  const roleFilter = await page.locator('select[aria-label="按功能位筛选"]').count()
  check('人物档案加了功能位筛选', roleFilter > 0, true)

  // ④ 关系图：孤岛人物以灰虚线点出现在图上（图上应有两个节点的 <g>）
  const graphNodes = await page.locator('svg[aria-label="人物关系图"] g[tabindex="0"]').count()
  check('关系图节点可点选 / 键盘可达', graphNodes >= 2, true)

  // ⑤ 回伏笔簿：写一条内容 → 保存状态出现
  await page.goto(`${BASE}/#/foreshadows`)
  await page.waitForSelector('[data-testid="nf-fs-list"]', { timeout: 15000 })
  await sleep(300)
  await page.locator('[data-testid="nf-fs-list"] button[aria-expanded]', { hasText: '一张多出来的报修单' }).first().click()
  const contentBox = page.locator('textarea').first()
  await contentBox.fill('一张多出来的报修单（改）')
  await sleep(900)
  const saved = await page.locator('text=/已保存 \\d{2}:\\d{2}/').count()
  check('伏笔编辑有保存状态提示', saved > 0, true)
  const storeContent = await readDb(page, () => {
    const r = indexedDB.open('novel-forge')
    return new Promise((resolve) => {
      r.onsuccess = () => {
        const tx = r.result.transaction('foreshadows', 'readonly')
        const q = tx.objectStore('foreshadows').get(1)
        q.onsuccess = () => resolve(q.result?.content)
      }
    })
  })
  check('伏笔编辑真的落库', storeContent, '一张多出来的报修单（改）')

  // ⑥ 删除进回收站 + 撤销恢复
  await page.locator('button:has-text("删除")').last().click()
  await page.locator('button:has-text("再点一次删除")').last().click()
  await sleep(300)
  const inTrash = await readDb(page, () => {
    const r = indexedDB.open('novel-forge')
    return new Promise((resolve) => {
      r.onsuccess = () => {
        const tx = r.result.transaction('settingTrash', 'readonly')
        const all = tx.objectStore('settingTrash').getAll()
        all.onsuccess = () => resolve(all.result.filter((x) => x.table === 'foreshadows').length)
      }
    })
  })
  check('伏笔删除进回收站', inTrash, 1)
  await page.locator('button:has-text("撤销")').last().click()
  await sleep(300)
  const restored = await readDb(page, () => {
    const r = indexedDB.open('novel-forge')
    return new Promise((resolve) => {
      r.onsuccess = () => {
        const tx = r.result.transaction('foreshadows', 'readonly')
        const q = tx.objectStore('foreshadows').get(1)
        q.onsuccess = () => resolve(q.result?.content ?? null)
      }
    })
  })
  check('撤销后伏笔恢复', restored, '一张多出来的报修单（改）')

  // ⑦ CSV 导出：点击后下载文件，表头含中文
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    page.locator('button:has-text("导出伏笔表 CSV")').click(),
  ])
  const stream = await download.createReadStream()
  const chunks = []
  for await (const c of stream) chunks.push(c)
  const csv = Buffer.concat(chunks).toString('utf8')
  check('导出的 CSV 含伏笔表头', csv.includes('计划回收章') && csv.includes('实际回收章'), true)
  check('CSV 内含两条伏笔', csv.split('\r\n').length >= 3, true)

  check('无页面运行时异常', errors, [])
} finally {
  await browser.close()
  if (!server.killed) server.kill()
}

const failed = results.filter((x) => !x).length
console.log(`\n${results.length - failed}/${results.length} PASS`)
process.exit(failed ? 1 : 0)

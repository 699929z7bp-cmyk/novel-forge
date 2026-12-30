/**
 * S-3【P0】总览字数链路验证（批次 K 单独出脚本，不拍脑袋改代码）。
 *
 * 要证明两件事：
 *   1) 正常编辑器路径：打开正文 → 打字 → 自动保存 → 侧栏「已写 X 字」与总览「全书 X 字」一致；
 *   2) 整库替换路径（备份恢复 / 导入 JSON / 快照恢复走的就是这条路）：正文被绕过 Dexie 钩子整批换掉之后，
 *      ① 总览「全书 X 字」必须立刻是真数（它从 chapters.content 现算，不信增量账本）；
 *      ② 侧栏字数在重新进书后必须自愈到真数（resetWordTally → 进书 seedWordTally），
 *         不能停在旧值，也不能归零不起来。
 *
 * 跑法：npm run build && node e2e/verify-overview-words.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { chromiumLaunchOptions } from './chromium.mjs'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4191)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = spawn(
  process.execPath,
  [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    'preview',
    '--port',
    String(PORT),
    '--strictPort',
    '--host',
    '127.0.0.1',
  ],
  { cwd: root, stdio: 'ignore' },
)
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`,
  )
  if (!ok) fail.push(name)
}

for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    /* 还没起来 */
  }
  await sleep(250)
}

const { chromium } = await import('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'e2e-fake-token')
    localStorage.setItem('nf:sync-user', 'e2e')
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))

  // 灌一本 2 章、共 10 字的书（直接写 IndexedDB，正是当初 S-3 的实拍条件）
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await sleep(500)
  await page.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const tx = db.transaction(['projects', 'chapters', 'volumes'], 'readwrite')
    const now = Date.now()
    tx.objectStore('projects').put({
      id: 1,
      gid: crypto.randomUUID(),
      title: '字数链路',
      genreGroup: '玄幻',
      subGenres: ['东方玄幻'],
      tags: ['升级'],
      pitch: '一个只会数数的少年。',
      channel: '男频免费',
      targetWords: 200000,
      chapterWords: 2000,
      dailyWords: 6000,
      stockWords: 0,
      startDate: '2026-01-01',
      createdAt: now,
      updatedAt: now,
    })
    tx.objectStore('volumes').put({
      id: 1,
      gid: crypto.randomUUID(),
      projectId: 1,
      index: 0,
      title: '第一卷',
      goal: '',
      createdAt: now,
      updatedAt: now,
    })
    const mk = (id, index, content) => ({
      id,
      gid: crypto.randomUUID(),
      projectId: 1,
      volumeId: 1,
      index,
      title: `第${index}章`,
      content,
      status: 'draft',
      hookType: '',
      pleasureType: '',
      characterIds: [],
      wordTarget: 2000,
      goal: '',
      conflict: '',
      createdAt: now,
      updatedAt: now,
    })
    tx.objectStore('chapters').put(mk(1, 1, '一二三四五'))
    tx.objectStore('chapters').put(mk(2, 2, '六七八九十'))
    await new Promise((res) => {
      tx.oncomplete = res
    })
    db.close()
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)

  // 总览的「全书 X 字」在默认收起的进度区里，读之前先全部展开
  const readTiles = async () => {
    await page.evaluate(() => {
      document.querySelectorAll('main details').forEach((d) => {
        d.open = true
      })
      // FoldSection 是 button[aria-expanded] 控制的挂载/卸载，收起的区根本没渲染内容
      document.querySelectorAll('main button[aria-expanded="false"]').forEach((b) => {
        b.click()
      })
    })
    await sleep(350)
    return page.evaluate(() => {
      const num = (sel) => {
        const t = document.querySelector(sel)?.textContent || ''
        const m = t.match(/([\d,]+)/)
        return m ? Number(m[1].replace(/,/g, '')) : null
      }
      const body = document.querySelector('main')?.textContent || ''
      const all = body.match(/全书\s*([\d,]+)/)
      return {
        sidebar: num('[data-testid="sidebar-words"]'),
        book: all ? Number(all[1].replace(/,/g, '')) : null,
      }
    })
  }

  const waitFor = async (want, tries = 40) => {
    for (let i = 0; i < tries; i++) {
      const r = await readTiles()
      if (r.sidebar === want && r.book === want) return r
      await sleep(250)
    }
    return await readTiles()
  }

  // ---- 路径 1：正常编辑器 ----
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('article')
  await page.locator('article').first().click()
  await sleep(900)
  await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="sidebar-words"]', { timeout: 20000 })
  check('1) 进书后侧栏与总览都是 10', await waitFor(10), { sidebar: 10, book: 10 })

  await page.goto(`${BASE}/#/manuscript`, { waitUntil: 'domcontentloaded' })
  await sleep(800)
  const opt = page.locator('[role="listbox"] [role="option"]').first()
  if (await opt.count()) await opt.click()
  await sleep(500)
  const ta = page.locator('#manuscript-body')
  await ta.click()
  await ta.press('End')
  await ta.type('甲乙丙丁戊', { delay: 70 })
  await sleep(1200)

  await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="sidebar-words"]', { timeout: 20000 })
  check('2) 打完 5 字，总览全书与侧栏都是 15', await waitFor(15), { sidebar: 15, book: 15 })

  // ---- 路径 2：整库替换（绕过钩子，等价于备份恢复） ----
  // 追加 1 章 5 字，共 20 字；原生 IDB 写入 → Dexie 钩子不触发，账本停在 15
  await page.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const tx = db.transaction(['chapters'], 'readwrite')
    const now = Date.now()
    tx.objectStore('chapters').put({
      id: 3,
      gid: crypto.randomUUID(),
      projectId: 1,
      volumeId: 1,
      index: 3,
      title: '第3章',
      content: '子丑寅卯辰',
      status: 'draft',
      hookType: '',
      pleasureType: '',
      characterIds: [],
      wordTarget: 2000,
      goal: '',
      conflict: '',
      createdAt: now,
      updatedAt: now,
    })
    await new Promise((res) => {
      tx.oncomplete = res
    })
    db.close()
  })

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="sidebar-words"]', { timeout: 20000 })
  const broken = await readTiles()
  check('3) 绕过钩子换库后，总览全书照样是真数 20', broken.book, 20)

  // 重新进书：侧栏必须自愈（seedWordTally 重扫），不能停在旧值
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('article')
  await page.locator('article').first().click()
  await sleep(900)
  await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="sidebar-words"]', { timeout: 20000 })
  check('4) 重新进书后侧栏自愈到 20（不归零、不残留）', await waitFor(20), { sidebar: 20, book: 20 })

  check('5) 全程无页面异常', errors, [])
} finally {
  await browser.close()
  stop()
}

if (fail.length) {
  console.error(`\n${fail.length} 项失败：${fail.join('、')}`)
  process.exit(1)
}
console.log('\n全部通过')

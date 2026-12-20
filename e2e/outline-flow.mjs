/**
 * 大纲主链路用例：种子两卷 → 打开大纲页 → 体检出重叠红线；
 * 换成衔接两卷 → 绿灯「没有发现结构问题」。
 *
 * 分工：
 * - 表单建卷 / 填区间的录入与清洗，由 EntityList patch + clampVolume 单测覆盖；
 * - 分卷导出（bible / interop / 分卷 ZIP）由导出单测覆盖；
 * - 这个用例只验真实页面链路：Dexie 钩子 → useLiveQuery → 体检区渲染，
 *   且体检结论与 volumes.ts 纯函数口径一致（重叠报红、衔接绿灯）。
 *
 * 跑法：npm run test:e2e:outline   （先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4176)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(
  process.execPath,
  [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}

const fail = []
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  if (!ok) fail.push(name)
}

/* 本机 chromium 版本号会变（1234 → 1255 …），写死路径会让脚本在新机器上直接崩：按目录里最大的版本号找 */
const PW_DIR = (process.env.PW_DIR ?? `${process.env.LOCALAPPDATA ?? ''}\\ms-playwright`).replace(/\\$/, '')
const found = existsSync(PW_DIR)
  ? readdirSync(PW_DIR)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
      .map((d) => `${PW_DIR}\\d\\chrome-win64\\chrome.exe`.replace('\\d\\', `\\${d}\\`))
      .find(existsSync)
  : undefined
const CHROME = process.env.PW_CHROME ?? found
const browser = await chromium.launch({
  headless: true,
  ...(existsSync(CHROME) ? { executablePath: CHROME } : {}),
})

const errors = []

// 写一批项目 / 卷 / 章到 IndexedDB
const seed = (page, rows) =>
  page.evaluate(
    (rows) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('novel-forge')
        req.onsuccess = () => {
          const db = req.result
          const now = Date.now()
          const tx = db.transaction(['projects', 'volumes', 'chapters'], 'readwrite')
          rows.forEach((r) => {
            const { _store, ...rec } = r
            const store = _store === 'project' ? 'projects' : _store === 'volume' ? 'volumes' : 'chapters'
            tx.objectStore(store).put({ createdAt: now, updatedAt: now, ...rec })
          })
          tx.oncomplete = () => { db.close(); resolve() }
          tx.onerror = () => { db.close(); reject(tx.error) }
        }
        req.onerror = () => reject(req.error)
      }),
    rows,
  )

// 进入工作台（若停在确认页）并选中第一个项目
async function enterAndSelect(page) {
  await page.waitForFunction(
    () => !!document.querySelector('article') || document.body.innerText.includes('进入工作台'),
    null,
    { timeout: 15000 },
  )
  if (!(await page.locator('article').count())) {
    await page.getByRole('button', { name: '进入工作台' }).click()
    await sleep(500)
    await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
    await sleep(500)
  }
  await page.waitForSelector('article')
  await page.locator('article').first().click()
  await sleep(800)
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'e2e-fake-token')
    localStorage.setItem('nf:sync-user', 'e2e')
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())

  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await sleep(500)

  const now = Date.now()
  const vol = (id, index, from, to) => ({
    _store: 'volume', id, gid: crypto.randomUUID(), projectId: 1, index, order: index,
    title: `第${index}卷`, goal: '目标', conflict: '冲突', climax: '高潮', hook: '钩子',
    fromChapter: from, toChapter: to, characterIds: [], sideLines: '', status: '规划中',
    tags: [], note: '', storyDayFrom: null, storyDayTo: null,
  })
  const chap = (id, index) => ({
    _store: 'chapter', id, gid: crypto.randomUUID(), projectId: 1, index, title: `第${index}章`,
    goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [],
    wordTarget: 3000, content: '', status: 'draft',
  })

  // 场景 1：两卷区间重叠（20–30 章被两卷同时认领）
  await seed(page, [
    {
      _store: 'project', id: 1, gid: crypto.randomUUID(), title: '大纲链路', genreGroup: '玄幻',
      subGenres: ['东方玄幻'], tags: ['升级'], pitch: '种子书', channel: '男频',
      targetWords: 600000, chapterWords: 3000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01',
    },
    vol(1, 1, 1, 30),
    vol(2, 2, 20, 50),
    ...Array.from({ length: 50 }, (_, i) => chap(i + 1, i + 1)),
  ])

  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterAndSelect(page)

  await page.goto(`${BASE}/#/outline`, { waitUntil: 'domcontentloaded' })
  await sleep(600)

  const body1 = await page.locator('body').innerText()
  check('重叠场景：体检区出现「章范围重叠」红线', body1.includes('章范围重叠'))
  check('重叠场景：页面未抛 pageerror', errors.length === 0)

  // 场景 2：衔接两卷（1–40、41–80），四件事写全，字量落合理区间 → 绿灯
  await seed(page, [
    {
      _store: 'project', id: 1, gid: crypto.randomUUID(), title: '大纲链路', genreGroup: '玄幻',
      subGenres: ['东方玄幻'], tags: ['升级'], pitch: '种子书', channel: '男频',
      targetWords: 240000, chapterWords: 3000, dailyWords: 6000, stockWords: 0, startDate: '2026-01-01',
    },
    vol(1, 1, 1, 40),
    vol(2, 2, 41, 80),
    ...Array.from({ length: 80 }, (_, i) => chap(i + 1, i + 1)),
  ])

  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterAndSelect(page)
  await page.goto(`${BASE}/#/outline`, { waitUntil: 'domcontentloaded' })
  await sleep(600)

  const body2 = await page.locator('body').innerText()
  check('衔接场景：体检区绿灯「没有发现结构问题」', body2.includes('没有发现结构问题'))
  check('衔接场景：不再出现「章范围重叠」', !body2.includes('章范围重叠'))
  check('衔接场景：页面未抛 pageerror', errors.length === 0)
} finally {
  await browser.close()
  stop()
}

if (fail.length || errors.length) {
  console.error(`\n失败 ${fail.length} 项；pageerror ${errors.length} 条`)
  process.exit(1)
}
console.log('\n大纲链路 e2e 全部通过')

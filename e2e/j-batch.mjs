/**
 * J 批次三块新交互的浏览器契约用例：
 *   1. 方向 60% 门禁：空方案被锁 → 显式豁免后可前进
 *   2. 人物弧线速览：按出场章升序，未出场置后
 *   3. 正文内联批注：列出 → 定位跳转 → 两步删除
 *
 * 纯浏览器链路验证：Dexie 钩子 → 渲染 → 事件；纯计算规则已在 node 单测覆盖。
 * 跑法：先 npm run build，再 node e2e/j-batch.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4176)
const BASE = `http://127.0.0.1:${PORT}`
const SHOT_DIR = path.join(root, '.tmp-export')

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
const stop = () => { if (!server.killed) server.kill() }
process.on('exit', stop)

for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}

const CHROME =
  process.env.PW_CHROME ??
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
const browser = await chromium.launch({
  headless: true,
  ...(existsSync(CHROME) ? { executablePath: CHROME } : {}),
})

const errors = []
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(() => {
    localStorage.setItem('nf:sync-token', 'j-fake-token')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())

  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))

  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'volumes', 'chapters', 'characters', 'annotations'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'J批次契约书', genreGroup: '玄幻', subGenres: [], tags: [],
        pitch: '契约用例', channel: '男频免费', targetWords: 200000, chapterWords: 2000, dailyWords: 6000,
        stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('volumes').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 0, title: '第一卷', goal: '', createdAt: now, updatedAt: now })
      const chapter = (id, index, content) => ({
        id, gid: crypto.randomUUID(), projectId: 1, volumeId: 1, index, title: `第${index}章`, content,
        status: 'draft', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, goal: '', conflict: '',
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put(chapter(1, 1, '这是第一段正文，用来测试批注锚点定位是否准确无误。先出场推门进来。'))
      tx.objectStore('chapters').put(chapter(2, 2, ''))
      const C = tx.objectStore('characters')
      C.put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '先出场', aliases: [], role: '主角', want: '', obstacle: '', relationCurve: '', firstChapter: 2, createdAt: now, updatedAt: now })
      C.put({ id: 2, gid: crypto.randomUUID(), projectId: 1, name: '未出场', aliases: [], role: '配角', want: '', obstacle: '', relationCurve: '', firstChapter: null, createdAt: now, updatedAt: now })
      tx.objectStore('annotations').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, chapterNo: 1, start: 2, end: 5,
        anchor: '第一段', body: '这里要补伏笔', createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)

  // ── 1. 方向 60% 门禁 ──────────────────────────────────────────────
  await page.goto(`${BASE}/#/direction`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[aria-disabled="true"]', { timeout: 10000 })
  const lockedText = await page.locator('[aria-disabled="true"]').first().innerText()
  // 文案在 P1-A4 从「不能前进」改成「建议先补」：门禁照旧锁，话不再喊死
  check('空方案主操作被方向门禁锁住', lockedText.includes('建议先补') || lockedText.includes('红线'), true)
  const gateCard = page.locator('div.rounded-2xl').filter({ has: page.locator('[aria-disabled="true"]') })
  const beforeLinks = await gateCard.locator('a[href*="/setting"]').count()
  check('豁免前收口条内无可点前进链接', beforeLinks, 0)

  await page.getByRole('button', { name: /^仍然进入/ }).click()
  await sleep(300)
  const afterLinks = await page.locator('a[href*="/setting"]').count()
  check('豁免后出现可点的前进链接', afterLinks > 0, true)

  // ── 2. 人物弧线速览排序 ───────────────────────────────────────────
  await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
  await page.locator('section:has-text("弧线速览")').waitFor({ timeout: 10000 })
  const arcSection = page.locator('section:has-text("弧线速览")')
  // 只取弧线卡本身：分区标题容器也是 .rounded-xl，按容器取会把「规划中」这类标题混进名单
  const cards = arcSection.locator('[data-testid="nf-arc-card"]')
  const names = await cards.evaluateAll((els) =>
    els.map((e) => {
      const s = e.querySelector('span.font-medium.text-ink')
      return s ? s.textContent.trim() : ''
    }),
  )
  check('弧线按首现升序、未出场置后', names, ['先出场', '未出场'])
  const badges = await cards.evaluateAll((els) =>
    els.map((e) => e.querySelector('span.inline-flex')?.textContent.trim() ?? ''),
  )
  check('徽章写「正文首现 第 1 章」/「正文未出现 · 未规划」', badges, ['正文首现 第 1 章', '正文未出现 · 未规划'])
  // 分区：正文露过面的进「已登场」，只填了计划章的进「规划中」
  const groupTitles = await arcSection
    .locator('[data-testid^="nf-arc-group-"] button span.font-medium')
    .evaluateAll((els) => els.map((e) => e.textContent.trim()))
  check('弧线按来源分区', groupTitles, ['已登场', '还没进正文也没规划'])

  // ── 3. 正文内联批注 ───────────────────────────────────────────────
  await page.goto(`${BASE}/#/manuscript?index=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#manuscript-body', { timeout: 10000 })
  await sleep(400)

  await page.getByRole('button', { name: /^批注/ }).first().click()
  const drawer = page.locator('[aria-label="本章批注"]')
  await drawer.waitFor({ timeout: 5000 })
  check('抽屉列出批注内容', await drawer.innerText().then((t) => t.includes('这里要补伏笔')), true)
  check('锚点状态为在位', await drawer.innerText().then((t) => t.includes('锚点在位')), true)

  await drawer.getByRole('button', { name: '定位' }).click()
  await sleep(200)
  const sel = await page.evaluate(() => {
    const ta = document.getElementById('manuscript-body')
    return { start: ta.selectionStart, end: ta.selectionEnd }
  })
  check('点定位后选区落在批注区间', sel, { start: 2, end: 5 })

  await drawer.getByRole('button', { name: '删除' }).click()
  await sleep(150)
  await drawer.getByRole('button', { name: /^确认删除/ }).click()
  await sleep(300)
  check('删除后批注列表清空', await drawer.innerText().then((t) => t.includes('还没有批注')), true)

  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, 'e2e-j-batch.png') })

  check('全程无页面异常', errors, [])
} finally {
  await browser.close()
  stop()
}

if (fail.length) {
  console.error(`\n${fail.length} 项失败：${fail.join('、')}`)
  process.exit(1)
}
console.log('\n全部通过')
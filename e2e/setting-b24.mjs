/**
 * 设定页 · 第 10 批 #13 回归（引用索引来源注册表）。
 *
 *   1. 名词别名进索引：正文写「阿剑」也算用到「李剑」→ 引1
 *   2. 数值表的 unitAliases（栋/幢）**不**进词表：正文写「七幢」不算用到「七栋」→ 0引
 *   3. 正名照常命中：正文写「九号院」→ 引1
 *   4. 细纲「本章设定清单」里的人物条目跳到人物页 `/characters?id=`（以前拼 /setting?tab=人物，落空），
 *      落点卡片描边定位
 *
 * 跑法：先 npm run build，再 node e2e/setting-b24.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4208)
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
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'chapters', 'terms', 'numericFacts', 'characters'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '#13 回归', genreGroup: '都市', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const ch = (id, index, content) => ({
        id, gid: crypto.randomUUID(), projectId: 1, index, title: `第${index}章`, goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content, status: 'draft',
        createdAt: now, updatedAt: now,
      })
      // 「七幢」「阿剑」「九号院」「林川」各出现一次
      tx.objectStore('chapters').put(ch(1, 1, '七幢楼的灯都灭了。九号院的门开着，阿剑站在门口，林川跟在后面。'))
      tx.objectStore('terms').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, name: '李剑', aliases: ['阿剑'], type: '人物',
        definition: '', note: '', revealVolume: null, order: 1, createdAt: now, updatedAt: now,
      })
      const num = (id, name, value, unit, unitAliases) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, value, unit, unitAliases, tolerance: 0,
        note: '', createdAt: now, updatedAt: now,
      })
      tx.objectStore('numericFacts').put(num(1, '七栋', 7, '栋', ['幢']))
      tx.objectStore('numericFacts').put(num(2, '九号院', 9, '号', []))
      tx.objectStore('characters').put({
        id: 3, gid: crypto.randomUUID(), projectId: 1, name: '林川', aliases: [], role: '主角',
        appearance: '', personality: '', want: '', obstacle: '', background: '', relationCurve: '',
        catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: 1, createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put({
        id: 4, gid: crypto.randomUUID(), projectId: 1, name: '周岚', aliases: [], role: '助力者',
        appearance: '', personality: '', want: '', obstacle: '', background: '', relationCurve: '',
        catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: null, createdAt: now, updatedAt: now,
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const rows = page.getByTestId('nf-set-row')
const rowText = async (name) => {
  const row = rows.filter({ hasText: name }).first()
  await row.waitFor({ timeout: 20000 })
  return (await row.innerText()).replace(/\s+/g, ' ')
}

/* 1. 名词别名 */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })
// 索引建完才出「引N」：等到出现数字
await page.waitForFunction(() => /引\d/.test(document.body.textContent ?? ''), { timeout: 30000 })
ok('名词「李剑」被别名「阿剑」引到 1 次', (await rowText('李剑')).includes('引1'), await rowText('李剑'))

/* 2. 数值：unitAliases 不进词表 */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('数值表')}`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })
await page.waitForFunction(() => /引\d/.test(document.body.textContent ?? ''), { timeout: 30000 })
const seven = await rowText('七栋')
ok('「七栋」不被「七幢」算引用（0 引）', seven.includes('0引'), seven)
const nine = await rowText('九号院')
ok('「九号院」正名照常命中（引1）', nine.includes('引1'), nine)

/* 3. 细纲清单里的人物条目 → 人物页 ?id= */
await page.goto(`${BASE}/#/chapters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.getByRole('button', { name: '第 1 章 展开写目标' }).first().waitFor({ timeout: 20000 })
await page.getByRole('button', { name: '第 1 章 展开写目标' }).first().click()
const brief = page.locator('[data-testid="nf-chapter-brief"]')
await brief.waitFor({ timeout: 15000 })
await page.waitForFunction(
  () => {
    const el = document.querySelector('[data-testid="nf-chapter-brief"]')
    return !!el && !el.textContent?.includes('正在对索引')
  },
  { timeout: 30000 },
)
const items = page.locator('[data-testid="nf-chapter-brief-item"]')
await items.first().waitFor({ timeout: 15000 })
const hrefs = await items.evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''))
ok('清单里有跳人物页的链接', hrefs.some((h) => h.includes('/characters?id=')), hrefs.join(' | '))
ok('清单里没有 /setting?tab=人物 这种落空的链接', !hrefs.some((h) => h.includes('tab=%E4%BA%BA%E7%89%A9') || h.includes('tab=人物')))

await page.locator('[data-testid="nf-chapter-brief-item"][href*="/characters?id="]').first().click()
await page.waitForURL(/\/characters\?id=/, { timeout: 15000 })
ok('点下去落在人物页（带 id）', /\/characters\?id=3/.test(page.url()), page.url())
const card = page.locator('#nf-char-3')
await card.waitFor({ timeout: 15000 })
await sleep(600)
ok('落点卡片描边定位', /ring-brand/.test((await card.getAttribute('class')) ?? ''), (await card.getAttribute('class')) ?? '')
const other = page.locator('#nf-char-4')
ok('别的卡片不描边', !/ring-brand/.test((await other.getAttribute('class')) ?? ''))

ok('页面没有 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
if (fail.length) {
  console.log(`\n${fail.length} 项失败：`)
  for (const f of fail) console.log(' - ' + f)
  process.exit(1)
}
console.log('\n全绿')

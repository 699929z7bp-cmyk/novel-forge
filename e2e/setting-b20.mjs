/**
 * 设定页 · 第 6 批回归（页内体验增强）。
 *
 * 验的是「作者真这么用」，不是「有这些代码」：
 *   1. 多词：`青云 剑` 要同时命中两个词（旧代码是单串 includes → 0 条）
 *   2. 排除：`青云 -剑` 只留不含「剑」的那条
 *   3. 字段：`类型:门派` 只在类型字段里找，定义里出现不算
 *   4. 高亮：列表里命中词带底色，取的是最后一个正词（不是整串 `青云 剑`）
 *   5. 快筛「近一天改过」：只有更新时间在 24h 内的才算
 *   6. 命中片段：详情顶部出现「为什么这条被搜到」，且片段里有高亮
 *   7. 删除影响：被正文引用过的条目，确认按钮上写着被引几处
 *   8. 批量条：已选数带 role=status + aria-live（读屏会念）
 *   9. 自检：轻重写成「严重 / 建议」两个字，不只靠颜色
 *
 * 跑法：先 npm run build，再 node e2e/setting-b20.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4204)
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
  localStorage.setItem('nf:setting-audit-open', '1')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  await new Promise((res) => {
    const req = indexedDB.open('novel-forge')
    req.onsuccess = () => {
      const db = req.result
      const now = Date.now()
      const DAY = 86400000
      const tx = db.transaction(['projects', 'chapters', 'terms'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '长夜', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000,
        content: '青云剑宗在山顶。青云剑宗的剑冢三年不开。', status: 'draft', createdAt: now, updatedAt: now,
      })
      const terms = [
        { name: '青云剑宗', type: '门派', definition: '以剑入道的宗门', updatedAt: now },
        { name: '青云门', type: '门派', definition: '以符入道的宗门', updatedAt: now },
        { name: '血刀门', type: '势力', definition: '刀法粗野，来去如风', updatedAt: now - 10 * DAY },
      ]
      terms.forEach((t, i) =>
        tx.objectStore('terms').put({
          id: i + 1, gid: crypto.randomUUID(), projectId: 1, name: t.name, aliases: [], type: t.type,
          definition: t.definition, note: '', revealVolume: 1, order: i + 1,
          createdAt: now - 20 * DAY, updatedAt: t.updatedAt,
        }),
      )
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const TAB = encodeURIComponent('名词表')
const input = page.getByLabel('搜索这一栏')
const rows = page.getByTestId('nf-set-row')
const rowNames = async () => rows.evaluateAll((els) => els.map((e) => e.textContent.trim()))
const hasName = async (n) => (await rowNames()).some((t) => t.includes(n))
const search = async (q) => {
  await input.fill(q)
  await sleep(320)
}

await page.goto(`${BASE}/#/setting?tab=${TAB}`, { waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })
await sleep(400)
check('开局 3 条', (await rowNames()).length, 3)

/* 1. 多词 AND */
await search('青云 剑')
check('「青云 剑」只剩 1 条', (await rowNames()).length, 1)
ok('剩下的是青云剑宗', await hasName('青云剑宗'))
const marks = await page.getByTestId('nf-set-row').first().locator('mark').allTextContents()
ok('高亮取最后一个正词「剑」', marks.length > 0 && marks.every((m) => m.toLowerCase() === '剑'), JSON.stringify(marks))

/* 2. 排除 */
await search('青云 -剑')
check('「青云 -剑」也只剩 1 条', (await rowNames()).length, 1)
ok('排掉的是含剑的青云剑宗', (await hasName('青云门')) && !(await hasName('青云剑宗')))

/* 3. 字段限定 */
await search('门派')
check('裸词「门派」按整行找 = 2 条', (await rowNames()).length, 2)
await search('类型:门派')
check('「类型:门派」只在类型字段里找 = 2 条', (await rowNames()).length, 2)
await search('类型:剑')
check('「类型:剑」不过定义里的剑 = 0 条', (await rowNames()).length, 0)

/* 4. 快筛「近一天改过」 */
await search('')
const recentChip = page.getByTestId('nf-set-chip').filter({ hasText: '近一天改过' })
await recentChip.waitFor({ timeout: 5000 })
ok('快筛上写着条数 2（血刀门是 10 天前改的）', (await recentChip.textContent()).includes('2'), await recentChip.textContent())
await recentChip.click()
await sleep(300)
check('点下去只剩 24h 内改过的 2 条', (await rowNames()).length, 2)
ok('血刀门被筛掉', !(await hasName('血刀门')))
await page.getByRole('button', { name: /^全部 \d+$/ }).click()
await sleep(200)

/* 5. 命中片段（详情里说清为什么这条被搜到） */
await search('以剑入道')
await rows.first().click()
await sleep(400)
const snippet = page.getByTestId('nf-set-snippet')
ok('详情出现命中片段', await snippet.isVisible(), await snippet.textContent().catch(() => ''))
const snipMarks = await snippet.locator('mark').allTextContents()
ok('片段里词被高亮', snipMarks.includes('以剑入道'), JSON.stringify(snipMarks))
ok('片段带字段名（定位到「定义」）', (await snippet.textContent()).includes('定义'))

/* 6. 删除影响提示：这条被正文引用过 */
await search('青云剑宗')
await rows.first().click()
await sleep(600)
const refBox = page.getByText('正文引用').first()
await refBox.waitFor({ timeout: 15000 })
const refText = await page.getByTestId('nf-set-detail').textContent()
ok('引用数不为 0（种子里写了两处）', refText.includes('共 2 次'), refText.match(/共 \d+ 次/)?.[0] ?? '无')
const delBtn = page.getByRole('button', { name: /^删除「/ }).first()
const delTitle = await delBtn.getAttribute('title')
ok('删除的提示里写了「处引用会随之失效」', /处引用会随之失效/.test(delTitle ?? ''), delTitle ?? '')
await delBtn.click()
await sleep(200)
const armed = page.getByRole('button', { name: /^确认删除「/ }).first()
ok('确认按钮上写着被引几处', /被引 2 处/.test((await armed.textContent()) ?? ''), (await armed.textContent()) ?? '')
await armed.click()
await sleep(300)
await page.keyboard.press('Control+z')
await sleep(600)

/* 7. 批量条 aria-live */
await search('')
await rows.first().click()
await page.keyboard.press('Space')
await sleep(300)
const batch = page.getByTestId('nf-set-batch')
await batch.waitFor({ timeout: 5000 })
const live = await batch.locator('[role="status"]').getAttribute('aria-live')
check('已选数带 aria-live', live, 'polite')
ok('已选数是真的 1', (await batch.textContent()).includes('已选 1 条'), await batch.textContent())

/* 8. 自检轻重文字 */
const group = page.getByTestId('nf-audit-group').first()
await group.waitFor({ timeout: 20000 })
const groupText = await group.textContent()
ok('自检聚合行写出轻重（不再是纯颜色）', /严重|建议/.test(groupText), groupText)
await group.click()
await sleep(300)
const item = page.getByTestId('nf-audit-item').first()
await item.waitFor({ timeout: 10000 })
ok('自检明细行也写出轻重', /严重|建议/.test(await item.textContent()), await item.textContent())

ok('没有未捕获报错', errors.length === 0, errors.slice(0, 2).join(' | '))

console.log(`\n${fail.length ? `FAILED ${fail.length}: ${fail.join(' / ')}` : 'ALL PASS'}`)
await browser.close()
server.kill()
process.exit(fail.length ? 1 : 0)

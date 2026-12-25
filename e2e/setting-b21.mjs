/**
 * 设定页 · 第 7 批回归（卷次视图 / 导入模板 / 按序分卷 / 只看已填 / 会话浮条）。
 *
 *   1. 卷次下拉：每卷条数直接写在下拉里（全部卷 5 / 未标卷 2 / 第 1 卷 2）
 *   2. 选「第 1 卷」→ 只剩 2 条，卷次条写「第 1 卷 · 2 条」
 *   3. 「导出清单」真的下一份 CSV，表头 + 2 行
 *   4. 导入模板：空栏的空态里有下载入口，下下来是 BOM + 中文表头 + 一行示例
 *   5. 按序分卷：选 5 条、每卷 2 → 卷号 1,1,2,2,3，刷新后还在
 *   6. 只看已填：字段数变少、给出「还有 N 个空字段」出口，点回去恢复
 *   7. 会话浮条：改一条就出现「本次改了 1 条」，「只看这些」筛到 1 条，「清空」后消失
 *
 * 跑法：先 npm run build，再 node e2e/setting-b21.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4205)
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
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 }, acceptDownloads: true })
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
      const tx = db.transaction(['projects', 'terms'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '长夜', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const terms = [
        { name: '青云剑宗', type: '门派', definition: '以剑入道', vol: 1 },
        { name: '青云门', type: '门派', definition: '', vol: 1 },
        { name: '血刀门', type: '势力', definition: '刀法粗野', vol: 2 },
        { name: '引气诀', type: '功法', definition: '', vol: null },
        { name: '寒潭', type: '地点', definition: '', vol: null },
        { name: '旧符', type: '物品', definition: '一次性', vol: 3 },
      ]
      terms.forEach((t, i) =>
        tx.objectStore('terms').put({
          id: i + 1, gid: crypto.randomUUID(), projectId: 1, name: t.name, aliases: [], type: t.type,
          definition: t.definition, note: '', revealVolume: t.vol, order: i + 1,
          createdAt: now, updatedAt: now,
        }),
      )
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const rows = page.getByTestId('nf-set-row')
const names = async () => rows.evaluateAll((els) => els.map((e) => e.textContent.trim()))
const hasName = async (n) => (await names()).some((t) => t.includes(n))

await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })
await sleep(400)
check('开局 6 条', (await names()).length, 6)

/* 1. 卷次下拉的计数 */
const volSel = page.getByTestId('nf-set-volume-view')
await volSel.waitFor({ timeout: 5000 })
const opts = await volSel.locator('option').allTextContents()
ok('下拉里写「全部卷（6）」', opts.includes('全部卷（6）'), opts.slice(0, 3).join(' / '))
ok('下拉里写「未标卷（2）」', opts.includes('未标卷（2）'), opts.slice(0, 3).join(' / '))
ok('下拉里写「第 1 卷（2）」', opts.includes('第 1 卷（2）'), opts.slice(0, 4).join(' / '))

/* 2. 只看第 1 卷 */
await volSel.selectOption('1')
await sleep(350)
check('第 1 卷只剩 2 条', (await names()).length, 2)
ok('两条都是第 1 卷的', (await hasName('青云剑宗')) && (await hasName('青云门')))
const strip = page.getByTestId('nf-set-volume-strip')
ok('卷次条写「第 1 卷 · 2 条」', /第 1 卷 · 2 条/.test((await strip.textContent()) ?? ''), (await strip.textContent()) ?? '')

/* 3. 导出这一卷清单 */
const dl = page.waitForEvent('download', { timeout: 20000 })
// D-08：卷次条上的导出按钮已收进页头菜单，走「当前这一栏」
await page.getByRole('button', { name: '导出', exact: true }).click()
await page.getByTestId('nf-export-visible').click()
const file = await (await dl).path()
const csv = readFileSync(file, 'utf8')
ok('清单是带 BOM 的 CSV', csv.charCodeAt(0) === 0xfeff)
const lines = csv.replace(/^\uFEFF/, '').trim().split('\n')
check('表头 + 2 行数据', lines.length, 3)
ok('表头是中文标签（不是 name / type 这样的 key）', lines[0].includes('类型') && !lines[0].includes('"name"'), lines[0])
ok('内容含第 1 卷那两条', lines.slice(1).join('|').includes('青云剑宗') && lines.slice(1).join('|').includes('青云门'))

/* 4. 导入模板：换到空栏（约束词典）看空态入口 */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('约束词典')}`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
const tpl = page.getByTestId('nf-set-template')
await tpl.waitFor({ timeout: 20000 })
const dl2 = page.waitForEvent('download', { timeout: 20000 })
await tpl.click()
const d2 = await dl2
const f2 = await d2.path()
const tplCsv = readFileSync(f2, 'utf8')
ok('模板带 BOM', tplCsv.charCodeAt(0) === 0xfeff)
const tplLines = tplCsv.replace(/^\uFEFF/, '').trim().split('\n')
check('模板是 表头 + 一行示例', tplLines.length, 2)
ok('模板表头是中文标签（不是 key）', tplLines[0].includes('名称') || tplLines[0].includes('"'), tplLines[0].slice(0, 60))
ok('下载的文件名带栏目', /导入模板/.test(d2.suggestedFilename()), d2.suggestedFilename())

/* 5. 会话浮条 + 只看已填（在名词表里改一条） */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })
await sleep(400)
await rows.first().click()
await sleep(400)
const fieldCount = () => page.getByTestId('nf-set-field').count()
const before = await fieldCount()
ok('默认显示全部字段（> 3）', before > 3, String(before))
await page.getByTestId('nf-set-fields-only-filled').click()
await sleep(250)
const after = await fieldCount()
ok('只看已填后字段变少', after < before, `${before} → ${after}`)
const emptyBtn = page.getByTestId('nf-set-show-empty')
ok('给出「还有 N 个空字段」出口', await emptyBtn.isVisible(), (await emptyBtn.textContent()) ?? '')
await emptyBtn.click()
await sleep(250)
check('点出口回到全部字段', await fieldCount(), before)

/* 改名字 → 浮条出现 */
const nameInput = page.locator('[data-testid="nf-set-field"][data-field="name"] input').first()
await nameInput.fill('青云剑宗·改')
await sleep(900)
const bar = page.getByTestId('nf-set-session-bar')
ok('浮条出现并写「本次改了 1 条」', /本次改了 1 条/.test((await bar.textContent()) ?? ''), (await bar.textContent()) ?? '')
await bar.getByRole('button', { name: '只看这些' }).click()
await sleep(350)
check('「只看这些」筛到 1 条', (await names()).length, 1)
await bar.getByRole('button', { name: '清空' }).click()
await sleep(350)
ok('清空后浮条消失', (await page.getByTestId('nf-set-session-bar').count()) === 0)
check('清空后回到全部 6 条', (await names()).length, 6)

/* 6. 按序分卷：5 条每卷 2 → 1,1,2,2,3 */
await rows.first().click()
for (let i = 0; i < 5; i++) {
  await rows.nth(i).click()
  await page.keyboard.press('Space')
}
await sleep(300)
const batch = page.getByTestId('nf-set-batch')
ok('选到 5 条', /已选 5 条/.test((await batch.textContent()) ?? ''), (await batch.textContent()) ?? '')
await page.getByTestId('nf-set-split-per').fill('2')
await page.getByTestId('nf-set-split-run').click()
await sleep(1200)
const vols = await rows.evaluateAll((els) =>
  els.slice(0, 5).map((e) => (e.textContent.match(/卷(\d+)/) ?? [, '—'])[1]),
)
check('前 5 条的卷号是 1,1,2,2,3', vols, ['1', '1', '2', '2', '3'])

await page.reload({ waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })
await sleep(600)
const vols2 = await rows.evaluateAll((els) =>
  els.slice(0, 5).map((e) => (e.textContent.match(/卷(\d+)/) ?? [, '—'])[1]),
)
check('刷新后卷号还在（真落库）', vols2, ['1', '1', '2', '2', '3'])

ok('没有未捕获报错', errors.length === 0, errors.slice(0, 2).join(' | '))

console.log(`\n${fail.length ? `FAILED ${fail.length}: ${fail.join(' / ')}` : 'ALL PASS'}`)
await browser.close()
server.kill()
process.exit(fail.length ? 1 : 0)

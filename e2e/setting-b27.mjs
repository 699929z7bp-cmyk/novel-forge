/**
 * 设定页 · v26 新能力回归（2026-12-25）：
 *   1. 设定状态（在用 / 备查 / 废弃）：字段在详情里、落库、列表有徽标、快筛数得对
 *   2. 世界观自定义维度：下拉里能开新维度、落库、下次还在选项里
 *   3. 批量清空一格：勾多行 → 选字段 → 空值按类型落库
 *   4. 正文对不上：点扫描 → 报出数值冲突并给章节入口
 *   5. 改动流水：改完能在全书流水里看到这一条
 *   6. 按卷导 MD：选了卷次能导出
 *
 * 跑法：先 npm run build，再 node e2e/setting-b27.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4211)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}
process.on('exit', () => !server.killed && server.kill())

const fail = []
const check = (name, actual, expected) => {
  const good = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${good ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${good ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!good) fail.push(name)
}
const ok = (name, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
  if (!cond) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
// 404 是 vite preview 对 favicon 之类的正常回应，不算页面异常；只收真报错
page.on('console', (m) => m.type() === 'error' && !m.text().includes('Failed to load resource') && errors.push(m.text()))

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
      const tx = db.transaction(['projects', 'chapters', 'terms', 'worldDims', 'numericFacts', 'volumes', 'characters'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '状态回归', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      const ch = (id, index, title, content) => ({
        id, gid: crypto.randomUUID(), projectId: 1, index, title, goal: '', conflict: '', hookType: '', pleasureType: '',
        characterIds: [], wordTarget: 2000, content, status: 'draft', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put(ch(1, 1, '第1章', '楼栋一共七栋。沈砚数到第七栋时，门自己开了。'))
      const term = (id, name, type, note, revealVolume, lifecycle) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, type, aliases: [], definition: `${name}的定义`, note,
        revealVolume, lifecycle, createdAt: now + id, updatedAt: now + id,
      })
      tx.objectStore('terms').put(term(1, '青云宗', '门派', '老牌剑宗', 1, '在用'))
      tx.objectStore('terms').put(term(2, '旧山门', '地名', '旧址', null, '备查'))
      tx.objectStore('terms').put(term(3, '断刀盟', '组织', '写废的', null, '废弃'))
      tx.objectStore('terms').put(term(4, '寒江渡', '地名', '', null, '在用'))
      tx.objectStore('worldDims').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, dimension: '地理', content: '北境。', revealVolume: 1, order: 1, lifecycle: '在用', createdAt: now, updatedAt: now })
      tx.objectStore('numericFacts').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '楼栋', value: 12, unit: '栋', unitAliases: [], tolerance: 0, note: '', lifecycle: '在用', createdAt: now, updatedAt: now })
      tx.objectStore('volumes').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1卷', note: '', createdAt: now, updatedAt: now })
      tx.objectStore('characters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '沈砚', aliases: [], role: '主角', appearance: '', personality: '', want: '', obstacle: '', relationCurve: '', catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: 1, createdAt: now, updatedAt: now })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const dbTerm = (id) => page.evaluate(async (tid) => {
  return await new Promise((res) => {
    const req = indexedDB.open('novel-forge')
    req.onsuccess = () => {
      const g = req.result.transaction(['terms'], 'readonly').objectStore('terms').get(tid)
      g.onsuccess = () => res({ lifecycle: g.result?.lifecycle ?? null, note: g.result?.note ?? null, name: g.result?.name ?? null })
    }
  })
}, id)
const dbDim = () => page.evaluate(async () => {
  return await new Promise((res) => {
    const req = indexedDB.open('novel-forge')
    req.onsuccess = () => {
      const g = req.result.transaction(['worldDims'], 'readonly').objectStore('worldDims').getAll()
      g.onsuccess = () => res(g.result.map((r) => r.dimension))
    }
  })
})

// ---------- 1. 设定状态 ----------
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-set-list').waitFor({ timeout: 20000 })
await sleep(800)
check('快筛里有「备查」并数对', await page.getByTestId('nf-set-chip').filter({ hasText: '备查' }).count(), 1)
check('快筛里有「废弃」并数对', await page.getByTestId('nf-set-chip').filter({ hasText: '废弃' }).count(), 1)
ok('列表行显示「备查」徽标', await page.getByTestId('nf-set-row').filter({ hasText: '旧山门' }).innerText().then((t) => t.includes('备查')))
ok('列表行显示「废弃」徽标', await page.getByTestId('nf-set-row').filter({ hasText: '断刀盟' }).innerText().then((t) => t.includes('废弃')))

await page.getByTestId('nf-set-row').filter({ hasText: '青云宗' }).click()
await sleep(500)
const lifeSel = page.locator('[data-testid="nf-set-field"][data-field="lifecycle"] select')
check('详情里有「设定状态」下拉', await lifeSel.count(), 1)
check('三个状态都在选项里', await lifeSel.locator('option').allInnerTexts(), ['未选', '在用', '备查', '废弃'])
await lifeSel.selectOption('废弃')
await sleep(1200)
check('改状态会落库', (await dbTerm(1)).lifecycle, '废弃')

// ---------- 2. 自定义维度 ----------
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('世界观')}&id=1`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-set-list').waitFor({ timeout: 20000 })
await sleep(700)
const dimSel = page.locator('[data-setting-field="dimension"]')
ok('维度下拉有「＋ 自定义维度…」一项', await dimSel.locator('option').allInnerTexts().then((o) => o.some((x) => x.includes('自定义维度'))))
await dimSel.selectOption('__nf_custom__')
const dimInput = page.locator('[data-setting-field="dimension"] input')
await dimInput.waitFor({ timeout: 3000 })
await dimInput.fill('宗门谱系')
await dimInput.press('Enter')
await sleep(1200)
ok('自定义维度落库', (await dbDim()).includes('宗门谱系'))
ok('自定义维度留在选项里（下次能选）', await page.locator('[data-setting-field="dimension"] option').allInnerTexts().then((o) => o.includes('宗门谱系')))

// ---------- 3. 批量清空一格 ----------
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-set-list').waitFor({ timeout: 20000 })
await sleep(700)
await page.getByTestId('nf-set-row').filter({ hasText: '青云宗' }).click()
await page.getByTestId('nf-set-row').filter({ hasText: '寒江渡' }).click({ modifiers: ['Shift'] })
await sleep(400)
await page.getByTestId('nf-set-batch').waitFor({ timeout: 3000 })
const clearSel = page.getByTestId('nf-set-batch-clear')
await clearSel.selectOption({ label: '备注' })
// D-10：选完字段先出确认条，点「清空」才落库
await page.getByTestId('nf-set-batch-clear-confirm').waitFor({ timeout: 5000 })
await page.getByTestId('nf-set-batch-clear-confirm').getByRole('button', { name: '清空', exact: true }).click()
await sleep(1200)
const notes = await Promise.all([dbTerm(1), dbTerm(4)])
check('批量清空「备注」落库', notes.map((x) => x.note), ['', ''])

// ---------- 4. 正文对不上 ----------
const scanBtn = page.getByTestId('nf-scan-content')
await scanBtn.scrollIntoViewIfNeeded()
await scanBtn.click()
await page.waitForFunction(() => document.querySelector('[data-testid="nf-scan-item"]'), null, { timeout: 15000 }).catch(() => {})
const items = await page.getByTestId('nf-scan-item').allInnerTexts()
check('扫出一条数值冲突', items.length, 1)
ok('冲突写清登记值与正文值', items[0]?.includes('12') && items[0]?.includes('七'))

// ---------- 5. 改动流水 ----------
await page.getByTestId('nf-change-log').click()
await page.getByTestId('nf-change-log-list').waitFor({ timeout: 5000 }).catch(() => {})
const log = await page.getByTestId('nf-change-log-list').innerText().catch(() => '')
ok('流水里能看见刚改的「青云宗」', log.includes('青云宗'))
ok('流水里带栏名与字段名', log.includes('名词表') && log.includes('设定状态'))

// 关掉弹层
await page.keyboard.press('Escape')
await sleep(300)

// ---------- 6. 按卷导 MD ----------
await page.getByTestId('nf-set-volume-view').selectOption('1')
await sleep(500)
const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null)
// D-08：按卷导 MD 改走页头菜单的「当前这一栏 · Markdown」（卷次就是当前筛选）
await page.getByRole('button', { name: '导出', exact: true }).click()
await page.getByTestId('nf-export-visible-md').click()
const download = await dl
ok('选卷后能导出 Markdown', !!download)
if (download) console.log('  文件名:', download.suggestedFilename())

check('页面无未捕获异常', errors, [])
await browser.close()
console.log(fail.length ? `\n${fail.length} 项未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)

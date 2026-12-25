/**
 * 设定页 · 2026-12-25 新增能力回归：排序 / 复制 / 导出 Markdown。
 *
 * 三个能力都是这一轮加的，加的时候没有测试守着，下一轮改工具栏就会悄悄弄丢：
 *   1. 排序：四档循环（库顺序 / 最近改 / 按名字 / 按卷次），只换看法不改库；偏好写本机
 *   2. 复制：整行复制成「（副本）」，gid 必须重新生成（否则同步两行同一个身份）
 *   3. 导 MD：选中两条导出，文件名中文栏名，内容有批次标题与条目标题
 *
 * 跑法：先 npm run build，再 node e2e/setting-b26.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4202)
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
const ok = (name, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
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
      const tx = db.transaction(['projects', 'chapters', 'terms'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '排序复制导出', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      tx.objectStore('chapters').put({
        id: 1, gid: crypto.randomUUID(), projectId: 1, index: 1, title: '第1章', goal: '', conflict: '',
        hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '正文。', status: 'draft',
        createdAt: now, updatedAt: now,
      })
      const names = ['彩云', '阿七', '贝勒']
      names.forEach((name, i) => {
        tx.objectStore('terms').put({
          id: i + 1, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], kind: '组织',
          definition: `${name}的定义`, note: '', revealVolume: null, createdAt: now + i, updatedAt: now + i,
        })
      })
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await page.getByTestId('nf-set-list').waitFor({ timeout: 20000 })
await sleep(900)

const rows = () => page.getByTestId('nf-set-row').count()
const firstName = async () => (await page.getByTestId('nf-set-row').first().innerText()).split('\n')[0].trim()

/* 1. 默认是库顺序：彩云（id=1）在前 */
ok('默认库顺序，首行是彩云', (await firstName()).startsWith('彩云'))

/* 2. 排序按钮存在，点两下从「库顺序」到「按名字」 */
const sortBtn = page.getByTestId('nf-set-sort')
ok('工具栏有排序按钮', (await sortBtn.count()) === 1)
check('初始文案是库顺序', (await sortBtn.innerText()).trim(), '库顺序')
await sortBtn.click()
await sleep(300)
check('点一下变最近改', (await sortBtn.innerText()).trim(), '最近改')
await sortBtn.click()
await sleep(500)
check('点两下变按名字', (await sortBtn.innerText()).trim(), '按名字')
ok('按名字后首行是阿七（拼音序）', (await firstName()).startsWith('阿七'))
check('排序偏好写进本机', await page.evaluate(() => localStorage.getItem('nf:setting-sort')), 'name')

/* 3. 排序不改库：库里 order / createdAt 没被动过 */
const dbOrder = await page.evaluate(async () => {
  const db = await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
  })
  return await new Promise((res) => {
    const q = db.transaction('terms').objectStore('terms').getAll()
    q.onsuccess = () => res(q.result.map((x) => [x.id, x.name]))
  })
})
check('库里顺序没被排序改动', dbOrder, [[1, '彩云'], [2, '阿七'], [3, '贝勒']])

/* 4. 复制：选中首行（阿七）→ 复制 → 多一条「阿七（副本）」 */
await page.getByTestId('nf-set-row').first().click()
await sleep(400)
const dupBtn = page.getByTestId('nf-set-duplicate')
ok('详情头有复制按钮', (await dupBtn.count()) === 1)
await dupBtn.click()
await sleep(900)
check('复制后多一条', await rows(), 4)
const namesInDb = await page.evaluate(async () => {
  const db = await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
  })
  return await new Promise((res) => {
    const q = db.transaction('terms').objectStore('terms').getAll()
    q.onsuccess = () => res(q.result.map((x) => x.name))
  })
})
ok('新条目名字带（副本）', namesInDb.includes('阿七（副本）'))
ok('原条目名字没被改', namesInDb.includes('阿七'))
check('复制后偏好仍然是按名字（没被复制打断）', await page.evaluate(() => localStorage.getItem('nf:setting-sort')), 'name')

/* 5. 复制出的行 gid 不同（同步不能两行同一个身份） */
const gids = await page.evaluate(async () => {
  const db = await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
  })
  return await new Promise((res) => {
    const q = db.transaction('terms').objectStore('terms').getAll()
    q.onsuccess = () => res(q.result.map((x) => x.gid))
  })
})
ok('四条 gid 各不相同', new Set(gids).size === gids.length && gids.length === 4)

/* 6. 刷新后复制仍在（真的落库，不是屏上假象） */
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(1000)
check('刷新后仍是 4 条', await rows(), 4)

/* 7. 批量导出 Markdown：选两条 → 导 MD */
await page.getByTestId('nf-set-row').first().click()
await sleep(300)
await page.keyboard.press(' ')
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(200)
await page.keyboard.press(' ')
await sleep(400)
const pickedText = await page.getByTestId('nf-set-batch').innerText()
ok('批量条说已选 2 条', /已选 2 条/.test(pickedText))
// D-08：批量条上的「导 MD」已收进页头菜单，走「选中的几条 · Markdown」
await page.getByRole('button', { name: '导出', exact: true }).click()
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 8000 }),
  page.getByTestId('nf-export-picked-md').click(),
])
const file = await download.path()
check('文件名是中文栏名', download.suggestedFilename(), '名词表-选中 2 条.md')
const md = readFileSync(file, 'utf8')
ok('首行是批次标题', md.startsWith('# 名词表 · 选中 2 条'))
const heads = (md.match(/^## /gm) ?? []).length
check('两条各有一个二级标题', heads, 2)
ok('字段标题带粗体', /\*\*定义\*\*：/.test(md))

/* 8. 排序循环回库顺序后，首行回到彩云（不会把视图卡在某个档） */
const btn = page.getByTestId('nf-set-sort')
// 四档：按名字 → 按卷次 → 库顺序（两下就回到起点）
for (let i = 0; i < 2; i++) {
  await btn.click()
  await sleep(250)
}
check('循环一圈回到库顺序', (await btn.innerText()).trim(), '库顺序')
ok('回库顺序后首行仍是彩云', (await firstName()).startsWith('彩云'))

ok('无页面异常', errors.length === 0)
if (errors.length) console.log(errors)

await browser.close()
server.kill()
console.log(fail.length ? `\n${fail.length} 条未通过：${fail.join(' / ')}` : '\n全部通过')
process.exit(fail.length ? 1 : 0)
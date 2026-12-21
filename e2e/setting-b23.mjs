/**
 * 设定页 · 第 9 批 #12 回归（字段级 schema 单一真源）。
 *
 *   1. 导入带多余列：预览里必须说出「有 2 列没认出来」以及是哪两列（以前静默吞掉）
 *   2. 认不出的列不会变成库里的野字段（只落 schema 里有的 key）
 *   3. JSON 导入同样报未知 key
 *   4. 缺名字列 → 用 schema 的字段标题报错（约束词典 = 「约束名称」），不弹预览
 *
 * 跑法：先 npm run build，再 node e2e/setting-b23.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4207)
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

const readStore = (store) =>
  page.evaluate(
    (name) =>
      new Promise((res) => {
        const req = indexedDB.open('novel-forge')
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction(name, 'readonly')
          const q = tx.objectStore(name).getAll()
          q.onsuccess = () => res(q.result)
        }
      }),
    store
  )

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
      const tx = db.transaction(['projects', 'terms', 'constraints'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: '长夜', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      ;['甲', '乙'].forEach((n, i) =>
        tx.objectStore('terms').put({
          id: i + 1, gid: crypto.randomUUID(), projectId: 1, name: n, aliases: [], type: '地点',
          definition: '', note: '', revealVolume: null, order: i + 1, createdAt: now, updatedAt: now,
        })
      )
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const rows = page.getByTestId('nf-set-row')

/* 1. 名词表：导入带「首现章 / 状态」两列 —— 这两列 v21 已经删了，表里还在 */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
await rows.first().waitFor({ timeout: 20000 })
await sleep(400)

const csv = '名词,定义,首现章,状态\n寒潭,一次性地点,3,已用\n'
await page.locator('input[type="file"]').setInputFiles({
  name: '名词.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(csv, 'utf8'),
})
const dlg = page.getByRole('dialog').filter({ hasText: '导入预览' })
await dlg.waitFor({ timeout: 10000 })
const dlgText = await dlg.innerText()
ok('预览报出「有 2 列没认出来」', /有\s*2\s*列没认出来/.test(dlgText), dlgText.replace(/\n/g, ' | ').slice(0, 200))
ok('点名列名：首现章', dlgText.includes('首现章'))
ok('点名列名：状态', dlgText.includes('状态'))
const noticed = await page.getByTestId('nf-set-import-ignored').count()
check('提示块挂得上 testid（回归可抓）', noticed, 1)

await dlg.getByRole('button', { name: /写入\s*1\s*条/ }).click()
await sleep(1200)
const after = await readStore('terms')
const added = after.find((t) => t.name === '寒潭')
ok('行确实写进去了', !!added)
ok('认不出的列没有变成野字段', added && !('首现章' in added) && !('状态' in added) && !('firstChapter' in added), Object.keys(added ?? {}).join(','))
check('定义落到了对的列', added?.definition, '一次性地点')

/* 2. JSON 导入带未知 key */
await page.locator('input[type="file"]').setInputFiles({
  name: '名词.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify([{ name: '旧符', firstChapter: 9 }]), 'utf8'),
})
const dlg2 = page.getByRole('dialog').filter({ hasText: '导入预览' })
await dlg2.waitFor({ timeout: 10000 })
const jText = await dlg2.innerText()
ok('JSON 也报未知 key', /有\s*1\s*列没认出来/.test(jText) && jText.includes('firstChapter'), jText.replace(/\n/g, ' | ').slice(0, 200))
await dlg2.getByRole('button', { name: '取消' }).click()
await sleep(400)

/* 3. 约束词典：只给「能力词」列 —— 缺名字列，要用 schema 的标题报错 */
await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('约束词典')}`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(600)
await page.locator('input[type="file"]').setInputFiles({
  name: '约束.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from('能力词,禁区词\n报修单|看,白天\n', 'utf8'),
})
await sleep(900)
const toastHit = await page.getByText(/没找到「约束名称」这一列/).count()
ok('缺名字列时用字段标题报错（约束名称）', toastHit >= 1, String(toastHit))
check('没有弹预览', await page.getByRole('dialog').filter({ hasText: '导入预览' }).count(), 0)
check('约束表没被写入脏数据', (await readStore('constraints')).length, 0)

ok('页面没有 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
if (fail.length) {
  console.log(`\n${fail.length} 项失败：`)
  for (const f of fail) console.log(' - ' + f)
  process.exit(1)
}
console.log('\n全绿')

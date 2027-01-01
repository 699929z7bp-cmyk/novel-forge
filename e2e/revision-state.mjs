/**
 * 修订页状态门禁（0.4.7 起）
 *
 * 管的是「勾了就丢不掉」这件事：
 *   1. 老版本存在 localStorage 的清单勾选（存的是文案）会搬进项目行，旧键删掉
 *   2. 刷新后勾选还在（读的是项目行，不是本机缓存）
 *   3. 再勾一条，两笔都在；把 localStorage 整片清掉再刷新，勾选仍然在
 *
 * 跑法：先 npx vite build，再
 *   $env:PW_CHROME='...msedge.exe'; node e2e/revision-state.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4489
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let pass = 0
const fails = []
const check = (name, ok, detail) => {
  if (ok) {
    pass++
    console.log(`PASS  ${name}`)
  } else {
    fails.push(name)
    console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
  }
}

const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
process.on('exit', () => { if (!server.killed) server.kill() })
for (let i = 0; i < 160; i++) {
  try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) }
}

const seed = (page) => page.evaluate(() => new Promise((res) => {
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  // 老版本的清单勾选：存的是文案，还带一条改过文案的（映射不到，应当被丢掉）
  localStorage.setItem('novel-forge-checklist-1', JSON.stringify(['结局是否兑现了开篇的承诺', '这条文案早就删了']))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result, now = Date.now(), g = () => crypto.randomUUID()
    const names = [...db.objectStoreNames]
    const tx = db.transaction(names, 'readwrite')
    for (const n of names) tx.objectStore(n).clear()
    const put = (t, v) => { if (db.objectStoreNames.contains(t)) tx.objectStore(t).put({ gid: g(), createdAt: now, updatedAt: now, ...v }) }
    put('projects', { id: 1, title: '夜班守则', genreGroup: '现实与时代类', subGenres: ['现代都市'], tags: ['规则怪谈'], pitch: '一个只能靠卖货换线索的夜班店员。', channel: '男频', targetWords: 2000000, chapterWords: 2000, dailyWords: 6000, stockWords: 150000, startDate: '2026-01-01' })
    put('direction', { projectId: 1, pov: '第三人称限知', structure: '单线推进', tone: '冷幽默', style: '口语短句', oneLine: '一个只能靠卖货换线索的夜班店员，在规则怪谈里做账。', version: 1, history: [] })
    const para = '便利店的灯在凌晨三点会自己闪两下。他数过，不多不少，两下。'
    for (let i = 1; i <= 8; i++) put('chapters', { id: i, projectId: 1, index: i, title: `第 ${i} 章`, content: Array.from({ length: 4 }, () => para).join('\n\n'), status: 'done', storyDay: i, wordTarget: 2000, characterIds: [] })
    tx.oncomplete = res
  }
}))

/** 直接读 IndexedDB 里的项目行，绕开界面：证明状态真的落库了 */
const projectRow = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const tx = db.transaction('projects', 'readonly')
    const q = tx.objectStore('projects').get(1)
    q.onsuccess = () => res({
      revisionChecks: q.result?.revisionChecks,
      styleAdopted: q.result?.styleAdopted,
      legacy: localStorage.getItem('novel-forge-checklist-1'),
      nf: localStorage.getItem('nf:checklist-1'),
    })
  }
}))

const { chromium } = await import('playwright')
const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errs = []
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load')) errs.push(m.text().slice(0, 160)) })
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await seed(page)
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const item = (label) => page.locator('label', { hasText: label }).locator('input[type=checkbox]')
const LAST = '结局是否兑现了开篇的承诺'
const FIRST = '主线是否闭合（所有伏笔回收了吗）'

/* 1. 老数据搬家 */
await page.goto(`${BASE}/#/revision`, { waitUntil: 'domcontentloaded' })
await sleep(2200)
let row = await projectRow(page)
check('老键文案映射成稳定 key 写进项目行', JSON.stringify(row.revisionChecks) === JSON.stringify(['promise-paid']), row.revisionChecks)
check('映射不到的老文案被丢掉（不写垃圾值）', Array.isArray(row.revisionChecks) && row.revisionChecks.length === 1, row.revisionChecks)
check('搬完删掉老键', row.legacy === null, row.legacy)
check('搬完不再写新键（不再依赖 localStorage）', row.nf === null, row.nf)
check('界面上那条显示为已勾选', await item(LAST).isChecked())

/* 2. 刷新还在 */
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(2000)
check('刷新后勾选还在', await item(LAST).isChecked())

/* 3. 再勾一条 */
await item(FIRST).click()
await sleep(800)
row = await projectRow(page)
check('再勾一条写进项目行（两条都在）', Array.isArray(row.revisionChecks) && row.revisionChecks.length === 2 && row.revisionChecks.includes('plot-closed'), row.revisionChecks)

/* 4. 清掉整片 localStorage —— 模拟换机器 / 清缓存 */
await page.evaluate(() => localStorage.clear())
await page.evaluate(() => {
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
})
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(2000)
check('本机缓存清空后勾选仍在（读的是书里的数据）', (await item(LAST).isChecked()) && (await item(FIRST).isChecked()))
check('清缓存后没有报错', errs.length === 0, errs)

await browser.close()
server.kill()

if (fails.length) {
  console.log(`\n${fails.length} 项未通过`)
  process.exit(1)
}
console.log(`\n===== ${pass}/${pass} PASS =====`)

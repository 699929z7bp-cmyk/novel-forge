/** 一次性截图脚本（不进仓库流程）：P3 页面实拍。跑完自己退出。 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4190
const BASE = `http://127.0.0.1:${PORT}`
const OUT = path.join(root, '.tmp-shots')
mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

for (let i = 0; i < 80; i++) {
  try {
    const res = await fetch(BASE)
    if (res.ok) break
  } catch {}
  await sleep(250)
}

const { chromium } = await import('playwright')
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PW_CHROME,
})
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })
await ctx.addInitScript(() => {
  localStorage.setItem('nf:sync-token', 'e2e-fake-token')
  localStorage.setItem('nf:sync-user', 'e2e')
})
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await sleep(700)
await page.evaluate(async () => {
  const db = await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
  })
  const now = Date.now()
  const tx = db.transaction(['projects', 'terms', 'factions', 'powerSystems', 'shareNotes'], 'readwrite')
  tx.objectStore('projects').put({
    id: 1, gid: crypto.randomUUID(), title: '青蚨记', genreGroup: '玄幻', subGenres: ['东方玄幻'],
    tags: ['升级'], pitch: '会飞的铜钱。', channel: '男频免费', targetWords: 200000, chapterWords: 2000,
    dailyWords: 6000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now,
  })
  const term = (id, name, type, def, aliases, vol) => ({
    id, gid: crypto.randomUUID(), projectId: 1, name, type, definition: def, aliases, revealVolume: vol,
    note: '', createdAt: now, updatedAt: now,
  })
  tx.objectStore('terms').put(term(1, '青蚨', '物品', '会飞的铜钱，母子相寻。拿母钱引子钱，钱自己会回家。', ['飞钱', '子母钱'], 1))
  tx.objectStore('terms').put(term(2, '临江新村', '地名', '江边九十年代的老小区，六层无电梯。', [], null))
  tx.objectStore('terms').put(term(3, '夜班表', '物品', '物业贴在传达室的排班表，被人改过三次。', [], 1))
  tx.objectStore('factions').put({
    id: 1, gid: crypto.randomUUID(), projectId: 1, name: '听雪楼', type: '宗门',
    ideology: '以剑证道，不收带钱上山的弟子', stance: '北境 · 与朝天阙对峙三十年',
    allies: [], enemies: [], note: '楼主姓沈，断了三根手指。', revealVolume: 2, order: 1,
    createdAt: now, updatedAt: now,
  })
  tx.objectStore('powerSystems').put({
    projectId: 1, tiers: [{ name: '淬体', mark: '一', condition: '负重百斤行十里', revealVolume: null }],
    advance: '打熬筋骨，三年一小成', jumpRule: '', ceiling: '凡人止步，再上是仙', relation: '青蚨只认境界，不认人',
    updatedAt: now,
  })
  await new Promise((res) => {
    tx.oncomplete = res
  })
  db.close()
})

await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('article')
await page.locator('article').first().click()
await page.waitForTimeout(800)
await page.goto(`${BASE}/#/setting`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1200)

// 1) 导出菜单
await page.getByRole('button', { name: '导出', exact: true }).click()
await sleep(400)
await page.screenshot({ path: path.join(OUT, 'p3-export-menu.png') })

// 2) 分享弹层（先生成一条 + 留一条批注）
await page.getByRole('menuitem', { name: /分享只读链接/ }).click()
await page.waitForTimeout(400)
await page.getByRole('button', { name: '生成新链接并复制' }).click()
await page.waitForTimeout(900)
const token = await page.evaluate(async () => {
  const db = await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => res(r.result)
  })
  const rows = await new Promise((res) => {
    const t = db.transaction('shares', 'readonly')
    const q = t.objectStore('shares').getAll()
    q.onsuccess = () => res(q.result)
  })
  await new Promise((res) => {
    const t = db.transaction('shareNotes', 'readwrite')
    t.objectStore('shareNotes').add({
      token: rows[0].token, sectionId: 'terms', itemTitle: '青蚨',
      author: '沈编辑', text: '母钱子钱的关系第三章没讲清，建议在这里补一句触发条件。', at: Date.now(), resolved: false,
    })
    t.objectStore('shareNotes').add({
      token: rows[0].token, sectionId: 'factions', itemTitle: '听雪楼',
      author: '沈编辑', text: '「不收带钱上山的弟子」和后面收主角那段冲突。', at: Date.now() + 1000, resolved: false,
    })
    t.oncomplete = res
  })
  db.close()
  return rows[0].token
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(900)
await page.getByRole('button', { name: '导出', exact: true }).click()
await sleep(250)
await page.getByRole('menuitem', { name: /分享只读链接/ }).click()
await page.waitForTimeout(600)
await page.screenshot({ path: path.join(OUT, 'p3-share-dialog.png') })
await page.getByRole('button', { name: '关掉' }).click()
await sleep(200)

// 3) 只读页
await page.goto(`${BASE}/#/s/${token}`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1000)
await page.screenshot({ path: path.join(OUT, 'p3-share-page.png') })
await page.evaluate(() => window.scrollTo(0, 620))
await sleep(300)
await page.screenshot({ path: path.join(OUT, 'p3-share-notes.png') })

await browser.close()
stop()
console.log('done', token)
process.exit(0)

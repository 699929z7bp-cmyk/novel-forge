/**
 * 批次 C 验收实测：摘要宽 / 详情宽 / 页头高 / 导航形态。
 * 跑法：node e2e/measure-c.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4213
const BASE = `http://127.0.0.1:${PORT}`
const out = 'C:\\Users\\Administrator\\Doubao\\chats\\2026-12-25\\new-chat-1'
if (!existsSync(path.join(root, 'dist', 'index.html'))) { console.error('no dist'); process.exit(1) }
const { chromium } = await import(pathToFileURL(path.join(root, 'node_modules', 'playwright', 'index.mjs')).href)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) break } catch {} await sleep(250) }
process.on('exit', () => server.kill())

const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 }, deviceScaleFactor: 1 })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const now = Date.now()
  await new Promise((res) => {
    const tx = db.transaction(['projects'], 'readwrite')
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '布局实测', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', targetWords: 800000, chapterWords: 2000, dailyWords: 4000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now })
    tx.oncomplete = res
  })
  await new Promise((res) => {
    const tx = db.transaction(['terms'], 'readwrite')
    const s = tx.objectStore('terms')
    for (let i = 1; i <= 45; i++) s.put({ id: i, projectId: 1, name: `专名${String(i).padStart(2, '0')}·青云宗第${i}峰`, type: '地名', aliases: i % 3 === 0 ? [`别名${i}`] : [], definition: `这是第 ${i} 条定义，用来量一行摘要被截断到几个字。`, revealVolume: i % 4 === 0 ? null : Math.min(3, Math.ceil(i / 15)), note: '', lifecycle: '在用', order: i, createdAt: now + i, updatedAt: now + i })
    tx.oncomplete = res
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => !!document.querySelector('article') || document.body.innerText.includes('进入工作台'), null, { timeout: 15000 })
const enter = page.getByRole('button', { name: '进入工作台' })
if (await enter.count()) { await enter.click(); await sleep(400) }

const probe = async (w, h, tag) => {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  await sleep(1100)
  await page.screenshot({ path: path.join(out, `c-${tag}.png`) })
  const m = await page.evaluate(() => {
    const R = (el) => { const b = el?.getBoundingClientRect(); return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null }
    const cs = (el, k) => (el ? getComputedStyle(el)[k] : null)
    const tabs = document.querySelector('[role="tablist"]')
    const row = document.querySelector('[data-testid="nf-set-row"]')
    const nameSpan = row?.querySelector('span.truncate')
    const sumDiv = row ? [...row.querySelectorAll('div')].find((d) => String(d.className).includes('truncate')) : null
    const detailInner = document.querySelector('[data-testid="nf-set-detail"]')
    const detailCol = detailInner?.parentElement
    const listCard = row?.closest('div[class*="rounded-xl"][class*="border"]')
    const h1 = [...document.querySelectorAll('main h1')].find((e) => e.textContent.trim() === '设定')
    const header = h1?.parentElement?.parentElement?.parentElement
    const listScroll = listCard ? [listCard, ...listCard.querySelectorAll('div')].find((d) => getComputedStyle(d).overflowY === 'auto' && d.scrollHeight > d.clientHeight + 40) : null
    return {
      vp: [innerWidth, innerHeight],
      header: R(header),
      tabs: { ...R(tabs), dir: cs(tabs, 'flexDirection'), pos: cs(tabs, 'position') },
      listCard: R(listCard),
      detailCol: R(detailCol),
      nameW: R(nameSpan)?.w ?? null,
      summaryW: R(sumDiv)?.w ?? null,
      rowH: R(row)?.h ?? null,
      rowsVisible: listScroll ? Math.floor(listScroll.clientHeight / (row.getBoundingClientRect().height || 1)) : null,
      cardBottom: R(listCard) ? Math.round(R(listCard).y + R(listCard).h) : null,
    }
  })
  console.log(`\n=== ${w}x${h} ===\n` + JSON.stringify(m))
}

for (const [w, h, tag] of [[960, 620, '960'], [1280, 840, '1280'], [1440, 900, '1440'], [1920, 1080, '1920']]) await probe(w, h, tag)
await browser.close(); server.kill()

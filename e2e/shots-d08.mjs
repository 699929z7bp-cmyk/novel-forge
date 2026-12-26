/**
 * 本轮（0.1.91）截图：960 页签单行、页头「导出」菜单里的四分粒度。
 * 跑法：先 npm run build，再 node e2e/shots-d08.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4288
const BASE = `http://127.0.0.1:${PORT}`
const out = 'C:\\Users\\Administrator\\Doubao\\chats\\2026-12-25\\new-chat-1'
if (!existsSync(path.join(root, 'dist', 'index.html'))) { console.error('no dist'); process.exit(1) }
const { chromium } = await import(pathToFileURL(path.join(root, 'node_modules', 'playwright', 'index.mjs')).href)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) break } catch {} await sleep(250) }
process.on('exit', () => server.kill())

const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' })
const ctx = await browser.newContext({ viewport: { width: 960, height: 620 }, deviceScaleFactor: 1 })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const now = Date.now()
  await new Promise((res) => {
    const tx = db.transaction(['projects'], 'readwrite')
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '青蚨记', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', targetWords: 800000, chapterWords: 2000, dailyWords: 4000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now })
    tx.oncomplete = res
  })
  await new Promise((res) => {
    const tx = db.transaction(['terms'], 'readwrite')
    const s = tx.objectStore('terms')
    for (let i = 1; i <= 12; i++) s.put({ id: i, projectId: 1, name: `专名${String(i).padStart(2, '0')}·青云宗第${i}峰`, type: '地名', aliases: i % 3 === 0 ? [`别名${i}`] : [], definition: `这是第 ${i} 条定义，用来看摘要宽度。`, revealVolume: i % 4 === 0 ? null : Math.min(3, Math.ceil(i / 4)), note: '', lifecycle: '在用', order: i, createdAt: now + i, updatedAt: now + i })
    tx.oncomplete = res
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2500)
const enter = page.getByRole('button', { name: '进入工作台' })
if (await enter.count()) { await enter.click(); await sleep(400) }

const probe = async (w, h, tag) => {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(`${BASE}/#/setting?tab=名词表`, { waitUntil: 'domcontentloaded' })
  await sleep(1200)
  const tabs = await page.evaluate(() => {
    const bar = document.querySelector('[role="tablist"]')
    if (!bar) return null
    const r = bar.getBoundingClientRect()
    return { h: Math.round(r.height), scrollW: bar.scrollWidth, clientW: bar.clientWidth, wrap: getComputedStyle(bar).flexWrap }
  })
  console.log(`${tag} 页签条`, JSON.stringify(tabs))
  await page.screenshot({ path: path.join(out, `d08-${tag}.png`) })
  // 勾一条，让「选中的几条」从灰变亮
  await page.getByTestId('nf-set-row').first().click()
  await sleep(250)
  await page.keyboard.press(' ')
  await sleep(300)
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await sleep(400)
  const items = await page.getByRole('menuitem').allInnerTexts()
  console.log(`${tag} 菜单项：` + items.map((s) => s.replace(/\n/g, ' / ')).join(' | '))
  await page.screenshot({ path: path.join(out, `d08-menu-${tag}.png`) })
  await page.keyboard.press('Escape')
  await sleep(200)
}

for (const [w, h, tag] of [[960, 620, '960'], [1280, 840, '1280']]) await probe(w, h, tag)
await browser.close(); server.kill()
console.log('done')

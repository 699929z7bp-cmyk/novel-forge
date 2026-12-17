/** 一次性截图：P1 文案 + 视觉 收尾取证（浅/深、空态、删除两态、页脚） */
import { spawn } from 'node:child_process'
import { mkdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4182
const BASE = `http://127.0.0.1:${PORT}`
const OUT = path.join(root, '.tmp-shots')
if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) } }

const seed = (page, theme) => page.evaluate((th) => new Promise((res) => {
  if (th) localStorage.setItem('nf:theme', th); else localStorage.removeItem('nf:theme')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  const r = indexedDB.open('novel-forge')
  r.onsuccess = () => {
    const db = r.result
    const now = Date.now()
    const tx = db.transaction(['projects', 'characters', 'terms', 'factions'], 'readwrite')
    tx.objectStore('projects').put({ id: 1, gid: crypto.randomUUID(), title: '寒江雪', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', targetWords: 1200000, chapterWords: 2400, dailyWords: 6000, stockWords: 42000, startDate: '2026-01-01', createdAt: now, updatedAt: now })
    tx.objectStore('projects').put({ id: 2, gid: crypto.randomUUID(), title: '空本子', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', targetWords: 300000, chapterWords: 2000, dailyWords: 4000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now })
    tx.objectStore('characters').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '沈砚', aliases: ['阿砚'], role: '主角', appearance: '旧青衫', personality: '克制', want: '查清师门旧案', obstacle: '身世', relationCurve: '—', catchphrase: '刀在，人就在', keepsake: '断刀', faction: '听雪楼', arc: '隐忍 → 决断', firstChapter: 1, createdAt: now, updatedAt: now })
    tx.objectStore('terms').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '听雪楼', type: '势力', aliases: ['听雪'], definition: '北境情报楼', related: '沈砚', status: '已登场', note: '北境', firstChapter: 1, createdAt: now, updatedAt: now })
    tx.objectStore('terms').put({ id: 2, gid: crypto.randomUUID(), projectId: 1, name: '玄铁令', type: '道具', aliases: [], definition: '半块铁牌', related: '沈砚', status: '已登场', note: '', firstChapter: 3, createdAt: now, updatedAt: now })
    tx.objectStore('factions').put({ id: 1, gid: crypto.randomUUID(), projectId: 1, name: '听雪楼', type: '门派', ideology: '只卖消息，不卖人', stance: '中立', allies: [], enemies: ['朝天阙'], members: '沈砚', note: '北境', revealVolume: null, order: 1, createdAt: now, updatedAt: now })
    tx.objectStore('factions').put({ id: 2, gid: crypto.randomUUID(), projectId: 1, name: '朝天阙', type: '皇权', ideology: '一统', stance: '敌对', allies: [], enemies: ['听雪楼'], members: '', note: '', revealVolume: 2, order: 2, createdAt: now, updatedAt: now })
    tx.oncomplete = res
  }
}), theme)

const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME })
const shoot = async (file, theme, tab, after) => {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await seed(page, theme)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent(tab)}`, { waitUntil: 'domcontentloaded' })
  await sleep(1100)
  if (after) await after(page)
  await page.evaluate(() => {
    const main = document.querySelector('main')
    const lb = document.querySelector('[role="listbox"]')
    if (main && lb) {
      main.scrollTop += lb.getBoundingClientRect().top - main.getBoundingClientRect().top - 120
    }
  })
  await sleep(300)
  await page.screenshot({ path: path.join(OUT, file) })
  console.log('shot', file)
  await ctx.close()
}

await shoot('p1-light-faction.png', 'light', '势力', async (page) => {
  const rows = page.locator('[role="listbox"] [role="option"]')
  await rows.last().click()
  await sleep(300)
  await page.getByRole('button', { name: /^删除/ }).last().click()
  await sleep(350)
})

await shoot('p1-dark-faction.png', 'dark', '势力', async (page) => {
  const rows = page.locator('[role="listbox"] [role="option"]')
  await rows.first().click()
  await sleep(300)
})

await shoot('p1-light-empty.png', 'light', '名词表', async (page) => {
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('novel-forge-app') || '{}')
    raw.state = { ...(raw.state || {}), currentProjectId: 2 }
    localStorage.setItem('novel-forge-app', JSON.stringify(raw))
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(900)
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await sleep(900)
})

await browser.close()
process.exit(0)

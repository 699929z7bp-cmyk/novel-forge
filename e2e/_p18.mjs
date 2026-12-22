/** 临时探针：B7 关系筛选 / 章号上限 / 三件套筛选（不进 git） */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4268
const BASE = `http://127.0.0.1:${PORT}`
const OUT = process.env.OUT
if (!existsSync(path.join(root, 'dist', 'index.html'))) { console.error('先 build'); process.exit(1) }

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) break } catch { await sleep(250) } }
process.on('exit', () => !server.killed && server.kill())

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(BASE + '/#/projects', { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.setItem('nf:theme', 'light')
  localStorage.setItem('nf:sync-token', 's-fake-token')
  localStorage.setItem('nf:active-role', '作者')
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
  await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['projects', 'chapters', 'characters', 'relations', 'volumes'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B7 关系', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      for (let i = 1; i <= 3; i++) {
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: '第' + i + '章', goal: '', conflict: '',
          hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '', status: 'draft',
          createdAt: now, updatedAt: now,
        })
      }
      const names = ['沈砚', '顾长风', '周岚']
      names.forEach((name, i) => {
        tx.objectStore('characters').put({
          id: i + 1, gid: crypto.randomUUID(), projectId: 1, name, aliases: [],
          role: ['主角', '主要对手', '助力者'][i],
          appearance: '', personality: '', want: i === 2 ? '' : '活下去', obstacle: i === 2 ? '' : '旧账',
          background: '', relationCurve: i === 2 ? '' : '合作', catchphrase: '', keepsake: '', faction: '', arc: '',
          firstChapter: i + 1, createdAt: now, updatedAt: now,
        })
      })
      const rel = (id, fromId, toId, type, sinceChapter, note) => ({
        id, gid: crypto.randomUUID(), projectId: 1, fromId, toId, type, sinceChapter, note, createdAt: now, updatedAt: now,
      })
      tx.objectStore('relations').put(rel(1, 1, 2, '对立', 1, '结了死仇'))
      tx.objectStore('relations').put(rel(2, 1, 3, '盟友', null, '暂时同路'))
      tx.objectStore('relations').put(rel(3, 3, 99, '师徒', 2, '指向已删人物'))  // dangling：硬伤
      tx.objectStore('relations').put(rel(4, 1, 3, '盟友', 3, '重复的一条'))      // dup：硬伤
      tx.objectStore('relations').put(rel(5, 2, 3, '竞争', 2, ''))
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(BASE + '/#/characters', { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => /关系硬伤/.test(document.body.textContent ?? ''), { timeout: 20000 })
await sleep(1000)

const chips = await page.evaluate(() => {
  const box = document.querySelector('[data-testid="nf-rel-filters"]')
  return box ? box.innerText.replace(/\s+/g, ' ') : 'missing'
})
console.log('CHIPS:', chips)

const rows = () => page.evaluate(() => document.querySelectorAll('div[class*="max-h-[42vh]"] > *').length)
console.log('rows all:', await rows())

// 只看硬伤
await page.getByRole('button', { name: /^只看硬伤/ }).click()
await sleep(600)
console.log('rows issue:', await rows())
await page.screenshot({ path: OUT + '/shot-b7-issue.png' })

// 未标章
await page.getByRole('button', { name: /^未标章/ }).click()
await sleep(500)
console.log('rows nochapter:', await rows())

// 清除
await page.getByRole('button', { name: '清除筛选' }).first().click()
await sleep(500)
console.log('rows cleared:', await rows())

// 章号上限：第 99 章
const row1 = page.locator('div[class*="max-h-[42vh]"] > *').first()
const chInput = row1.locator('input[aria-label="从第几章开始"]')
await chInput.fill('99')
await sleep(700)
const warn = await page.locator('body').innerText()
console.log('WARN:', /第 99 章还不存在/.test(warn.replace(/\s+/g, ' ')) ? 'yes' : 'no')
await row1.scrollIntoViewIfNeeded()
await page.screenshot({ path: OUT + '/shot-b7-chapter-focus.png' })
// 移开焦点再看边框：warn 样式不能被 focus ring 盖住才叫「输入框变 warn」
await page.locator('body').click({ position: { x: 5, y: 5 } })
await sleep(400)
await row1.scrollIntoViewIfNeeded()
await page.screenshot({ path: OUT + '/shot-b7-chapter.png' })
const border = await chInput.evaluate((el) => getComputedStyle(el).borderColor)
const bg = await chInput.evaluate((el) => getComputedStyle(el).backgroundColor)
console.log('BORDER:', border, 'BG:', bg)
await chInput.fill('1')
await sleep(600)

// 说明 80 字 + 计数
const note = row1.locator('input[aria-label="关系说明"]')
console.log('note maxlength:', await note.getAttribute('maxlength'))
const counter = await row1.innerText()
console.log('COUNTER:', (counter.match(/\d+\/80/) ?? ['none'])[0])

// 三件套筛选
const three = page.getByRole('button', { name: /^三件套齐全/ })
await three.scrollIntoViewIfNeeded()
await three.click()
await sleep(900)
const cards = await page.$$eval('[id^="nf-char-"]', (els) => els.map((e) => e.id))
console.log('cards after 三件套:', JSON.stringify(cards))
await page.screenshot({ path: OUT + '/shot-b7-three.png' })

console.log('--- ERRORS ---')
console.log(errors.join('\n'))
await browser.close()
server.kill()

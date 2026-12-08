import { chromium } from 'playwright'
import path from 'node:path'
const BASE = 'http://localhost:4173/'
const SHOTS = path.resolve(import.meta.dirname, 'shots')
const EDGE = process.env['ProgramFiles(x86)'] + '\\Microsoft\\Edge\\Application\\msedge.exe'
const GEN = process.env.TEMP + '\\nf-gen-2000.json'

const idb = (page) => page.evaluate(() => new Promise((res) => {
  const req = indexedDB.open('novel-forge')
  req.onsuccess = () => {
    const db = req.result
    const out = { version: db.version }
    const g = db.transaction('chapters', 'readonly').objectStore('chapters').getAll()
    g.onsuccess = () => {
      const rows = g.result
      out.chapters = rows.length
      out.withGid = rows.filter((r) => typeof r.gid === 'string').length
      out.dupeGids = rows.length - new Set(rows.map((r) => r.gid)).size
      out.words = rows.reduce((s, r) => s + (r.content || '').length, 0)
      db.close(); res(out)
    }
  }
}))

const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--no-sandbox'] })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

const t0 = Date.now()
await page.goto(BASE + 'projects', { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
await page.locator('input[type=file]').setInputFiles(GEN)
await page.waitForTimeout(1000)
await page.getByRole('button', { name: '先备份再导入' }).click()
await page.waitForFunction(() => !document.body.innerText.includes('正在写入') && document.body.innerText.includes('两千章'), null, { timeout: 120000 }).catch(() => {})
await page.waitForTimeout(3000)
console.log('导入 2000 章耗时(含 UI):', ((Date.now() - t0) / 1000).toFixed(1) + 's')
console.log('导入后:', JSON.stringify(await idb(page)))
await page.screenshot({ path: path.join(SHOTS, 's202-2000-projects.png') })

await page.goto(BASE + 'overview', { waitUntil: 'networkidle' })
await page.waitForTimeout(3000)
await page.screenshot({ path: path.join(SHOTS, 's202-2000-overview.png') })
console.log('总览首屏文字长度:', await page.evaluate(() => document.body.innerText.length))
console.log('控制台错误:', errors.length ? JSON.stringify(errors.slice(0, 4)) : '无')
await browser.close()

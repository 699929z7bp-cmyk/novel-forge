import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:4173/'
const SHOTS = path.resolve(import.meta.dirname, 'shots')
const EDGE = process.env['ProgramFiles(x86)'] + '\\Microsoft\\Edge\\Application\\msedge.exe'
const REAL = 'H:\\元页创作平台_恢复合集\\04_数据\\备份快照\\novel-forge-backup-202612061640.json'

const idb = (page) =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const req = indexedDB.open('novel-forge')
        req.onsuccess = () => {
          const db = req.result
          const out = { version: db.version, stores: Array.from(db.objectStoreNames) }
          const tx = db.transaction('chapters', 'readonly')
          const g = tx.objectStore('chapters').getAll()
          g.onsuccess = () => {
            const rows = g.result
            out.chapters = rows.length
            out.withGid = rows.filter((r) => typeof r.gid === 'string' && r.gid.length === 36).length
            out.dupeGids = rows.length - new Set(rows.map((r) => r.gid)).size
            const tp = db.transaction('projects', 'readonly')
            const gp = tp.objectStore('projects').getAll()
            gp.onsuccess = () => {
              out.projects = gp.result.length
              out.projectGids = gp.result.map((r) => r.gid)
              db.close()
              res(out)
            }
          }
        }
        req.onerror = () => res({ error: String(req.error) })
      }),
  )

const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

await page.goto(BASE + 'projects', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)
console.log('首次加载 DB:', JSON.stringify(await idb(page)))

// ① 导入真实备份：走真实 UI（隐藏 input + 二次确认弹窗）
await page.locator('input[type=file]').setInputFiles(REAL)
await page.waitForTimeout(800)
const dlg = page.getByText('导入会覆盖当前库')
console.log('确认弹窗出现:', (await dlg.count()) > 0)
await page.getByRole('button', { name: '先备份再导入' }).click()
await page.waitForTimeout(6000)
console.log('导入真实备份后:', JSON.stringify(await idb(page)))
await page.screenshot({ path: path.join(SHOTS, 's202-imported.png') })

// ② 载入示例数据（有正文的整本书），看页面能不能正常渲染
const seedBtn = page.getByRole('button', { name: /载入示例数据/ })
if (await seedBtn.count()) {
  await seedBtn.first().click()
  await page.waitForTimeout(4000)
}
await page.screenshot({ path: path.join(SHOTS, 's202-projects.png') })
console.log('载入示例后:', JSON.stringify(await idb(page)))

await page.goto(BASE + 'overview', { waitUntil: 'networkidle' })
await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(SHOTS, 's202-overview.png') })
console.log('overview 正文行数:', await page.evaluate(() => document.body.innerText.length))
console.log('控制台错误:', errors.length ? JSON.stringify(errors.slice(0, 5)) : '无')

await browser.close()


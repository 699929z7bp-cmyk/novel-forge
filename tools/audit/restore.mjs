import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve(import.meta.dirname, 'results')
fs.mkdirSync(OUT, { recursive: true })
const t = () => Date.now()
const R = { steps: {}, errors: [] }

const { browser, ctx, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text()) })

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const seeded = await seed(page, { books: 1, chapters: 2000 })
await setCurrent(page, seeded.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')

const counts = () => page.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  const one = (s) => new Promise((res, rej) => { const tx = db.transaction(s, 'readonly'); const q = tx.objectStore(s).count(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) })
  const out = {}
  for (const s of ['projects', 'chapters', 'characters', 'relations', 'retention', 'opsDaily', 'volumes']) out[s] = await one(s)
  db.close()
  return out
})

R.before = await counts()

const [dl] = await Promise.all([
  page.waitForEvent('download', { timeout: 240000 }),
  page.getByRole('button', { name: '备份', exact: true }).first().click(),
])
const backupPath = await dl.path()
R.backup = { sizeMB: +(fs.statSync(backupPath).size / 1048576).toFixed(2), name: dl.suggestedFilename() }

// wipe everything, prove the DB is really empty
await page.evaluate(async () => {
  const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
  const names = [...db.objectStoreNames]
  await new Promise((res) => { const tx = db.transaction(names, 'readwrite'); for (const n of names) tx.objectStore(n).clear(); tx.oncomplete = res })
  db.close()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(800)
R.afterWipe = await counts()

// restore through the real UI: pick file -> confirm dialog -> confirm
await page.locator('input[type=file]').setInputFiles(backupPath)
await page.waitForFunction(() => document.body.innerText.includes('导入会覆盖当前库'), null, { timeout: 60000 })
R.dialogText = (await page.evaluate(() => document.body.innerText)).match(/将导入[^\n]*\n[^\n]*/)?.[0] ?? ''
await shot(page, 'restore-dialog')

const t0 = t()
await page.getByRole('button', { name: '先备份再导入' }).click()
await page.waitForFunction(() => document.body.innerText.includes('已导入'), null, { timeout: 180000 })
R.restoreMs = t() - t0
R.toast = (await page.evaluate(() => document.body.innerText)).match(/已导入[^\n]*/)?.[0] ?? ''
await page.waitForTimeout(2500)
R.afterRestore = await counts()

// malformed file must be rejected before any wipe
const bad = path.join(OUT, 'bad.json')
fs.writeFileSync(bad, JSON.stringify({ app: 'novel-forge', version: 1, exportedAt: '', data: { projects: [], chapters: 'oops' } }))
await page.locator('input[type=file]').setInputFiles(bad)
await page.waitForTimeout(1200)
R.badToast = (await page.evaluate(() => document.body.innerText)).match(/备份里的[^\n]*|不是本软件[^\n]*|文件不是[^\n]*/)?.[0] ?? 'NO_ERROR_SHOWN'
R.afterBad = await counts()

const foreign = path.join(OUT, 'foreign.json')
fs.writeFileSync(foreign, JSON.stringify({ app: 'other-app', data: { projects: [] } }))
await page.locator('input[type=file]').setInputFiles(foreign)
await page.waitForTimeout(1200)
R.foreignToast = (await page.evaluate(() => document.body.innerText)).match(/备份里的[^\n]*|不是本软件[^\n]*|文件不是[^\n]*/)?.[0] ?? 'NO_ERROR_SHOWN'
R.afterForeign = await counts()

fs.writeFileSync(path.join(OUT, 'restore.json'), JSON.stringify(R, null, 2))
console.log(JSON.stringify(R, null, 2))
await browser.close()

import fs from 'node:fs'
import path from 'node:path'
import { launch, BASE, shot } from './lib.mjs'

const REAL = 'C:\\Users\\Administrator\\Documents\\novel-forge-backups\\novel-forge-backup-202612050742.json'
const OUT = 'C:\\Users\\Administrator\\AppData\\Local\\Temp\\nf-shots\\p204'
fs.mkdirSync(OUT, { recursive: true })

const countsOfJson = (file) => {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'))
  const n = (k) => (Array.isArray(j.data?.[k]) ? j.data[k].length : 0)
  return { projects: n('projects'), chapters: n('chapters'), volumes: n('volumes'), characters: n('characters'), terms: n('terms') }
}

const R = { expected: countsOfJson(REAL), steps: {}, errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 140)) })

const countDb = () =>
  page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    const one = (store) =>
      new Promise((res, rej) => {
        const g = db.transaction(store, 'readonly').objectStore(store).getAll()
        g.onsuccess = () => res(g.result || [])
        g.onerror = () => rej(g.error)
      })
    const chapters = await one('chapters')
    return {
      projects: (await one('projects')).length,
      chapters: chapters.length,
      volumes: (await one('volumes')).length,
      characters: (await one('characters')).length,
      terms: (await one('terms')).length,
      chapterTextLen: chapters.reduce((s, c) => s + String(c.content || '').length, 0),
      dbVersion: db.version,
      storeNames: db.objectStoreNames.length,
    }
  })

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'), null, { timeout: 60000 })
await page.waitForTimeout(500)

// ① 导入真实备份（含 before-import 自动备份下载）
const dlBefore = page.waitForEvent('download', { timeout: 30000 })
await page.setInputFiles('input[type=file]', REAL)
await page.waitForFunction(() => document.body.innerText.includes('导入会覆盖当前库'), null, { timeout: 20000 })
R.steps.dialog = { says: (await page.evaluate(() => document.body.innerText)).match(/将导入（(.*?)）\s*([^\n]+)/)?.[0] ?? null }
await shot(page, 'p204-confirm')
await page.getByRole('button', { name: '先备份再导入' }).click()
const d1 = await dlBefore
const d1p = path.join(OUT, d1.suggestedFilename())
await d1.saveAs(d1p)
R.steps.beforeImportBackup = { name: d1.suggestedFilename(), bytes: fs.statSync(d1p).size }
await page.waitForFunction(() => document.body.innerText.includes('小说工坊') && !!document.querySelector('aside'), null, { timeout: 60000 })
await page.waitForTimeout(1500)

R.steps.afterImport = await countDb()

// ② 导出
const dlOut = page.waitForEvent('download', { timeout: 30000 })
await page.getByRole('button', { name: '备份', exact: true }).click()
const d2 = await dlOut
const d2p = path.join(OUT, d2.suggestedFilename())
await d2.saveAs(d2p)
R.steps.exported = { name: d2.suggestedFilename(), counts: countsOfJson(d2p) }
await shot(page, 'p204-imported')

// ③ 再导入刚导出的那份
const dlBefore2 = page.waitForEvent('download', { timeout: 30000 })
await page.setInputFiles('input[type=file]', d2p)
await page.waitForFunction(() => document.body.innerText.includes('导入会覆盖当前库'), null, { timeout: 20000 })
await page.getByRole('button', { name: '先备份再导入' }).click()
const d3 = await dlBefore2
await d3.saveAs(path.join(OUT, d3.suggestedFilename()))
await page.waitForFunction(() => document.body.innerText.includes('小说工坊') && !!document.querySelector('aside'), null, { timeout: 60000 })
await page.waitForTimeout(1500)
R.steps.afterReimport = await countDb()

const same = (a, b) => a.projects === b.projects && a.chapters === b.chapters && a.volumes === b.volumes && a.characters === b.characters && a.terms === b.terms
R.verdict = {
  import_equals_file: same(R.steps.afterImport, R.expected),
  export_equals_import: same(R.steps.exported.counts, { ...R.steps.afterImport }),
  reimport_equals_export: same(R.steps.afterReimport, R.steps.exported.counts),
  textLenStable: R.steps.afterImport.chapterTextLen === R.steps.afterReimport.chapterTextLen,
}
console.log(JSON.stringify(R, null, 2))
await browser.close()

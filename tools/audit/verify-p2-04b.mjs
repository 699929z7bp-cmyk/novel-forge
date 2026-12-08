import { launch, BASE, shot } from './lib.mjs'
const BIG = 'C:\\Users\\Administrator\\AppData\\Local\\Temp\\nf-shots\\p204\\oversize.json'
const REAL = 'C:\\Users\\Administrator\\Documents\\novel-forge-backups\\novel-forge-backup-202612050742.json'
const R = { errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
const cnt = () =>
  page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
    const c = (s) => new Promise((res) => { const g = db.transaction(s, 'readonly').objectStore(s).count(); g.onsuccess = () => res(g.result) })
    return { projects: await c('projects'), chapters: await c('chapters') }
  })

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'), null, { timeout: 60000 })
await page.setInputFiles('input[type=file]', REAL)
await page.waitForFunction(() => document.body.innerText.includes('导入会覆盖当前库'), null, { timeout: 20000 })
const dl = page.waitForEvent('download', { timeout: 20000 }).catch(() => null)
await page.getByRole('button', { name: '先备份再导入' }).click()
await dl
await page.waitForFunction(() => document.body.innerText.includes('小说工坊') && !!document.querySelector('aside'), null, { timeout: 60000 })
await page.waitForTimeout(1500)
R.dbBefore = await cnt()

const t0 = Date.now()
await page.setInputFiles('input[type=file]', BIG)
await page.waitForFunction(() => (document.body.innerText || '').includes('上限'), null, { timeout: 90000 })
R.rejectedInMs = Date.now() - t0
const txt = await page.evaluate(() => document.body.innerText)
R.toast = txt.split('\n').filter((l) => l.includes('上限'))[0] || null
R.dialogOpened = txt.includes('导入会覆盖当前库')
R.dbAfter = await cnt()
await shot(page, 'p204-oversize')
console.log(JSON.stringify(R, null, 2))
await browser.close()

import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'

const setDaily = (page, pid, v) =>
  page.evaluate(async ({ pid, v }) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    await new Promise((res, rej) => {
      const tx = db.transaction('projects', 'readwrite')
      const st = tx.objectStore('projects')
      const g = st.get(pid)
      g.onsuccess = () => { const row = g.result; row.dailyWords = v; st.put(row) }
      tx.oncomplete = () => res()
      tx.onerror = () => rej(tx.error)
    })
  }, { pid, v })

const years = (txt) => [...txt.matchAll(/\b(2\d{3})-\d{2}-\d{2}\b/g)].map((m) => Number(m[1]))
const R = { checks: {}, errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text().slice(0, 140)) })

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const s = await seed(page, { books: 1, chapters: 80 })
await setCurrent(page, s.projectIds[0])

for (const v of [0, -3000]) {
  await setDaily(page, 100, v)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.innerText.includes('项目库'), null, { timeout: 60000 })
  await page.waitForTimeout(400)

  await page.evaluate(() => { location.hash = '#/ops' })
  await page.waitForTimeout(1500)
  const opsTxt = await page.evaluate(() => document.body.innerText)
  if (v === 0) await shot(page, 'p207-ops-unset')
  await page.evaluate(() => { location.hash = '#/overview' })
  await page.waitForTimeout(1500)
  const ovTxt = await page.evaluate(() => document.body.innerText)
  if (v === 0) await shot(page, 'p207-overview-unset')

  R.checks['daily=' + v] = {
    opsUnset: opsTxt.includes('还没设日更字数'),
    opsYears: years(opsTxt),
    ovUnset: ovTxt.includes('还没设日更') || ovTxt.includes('未设置'),
    ovYears: years(ovTxt),
    opsHasBogusDate: opsTxt.includes('26') && /2[3-9]\d\d-\d\d-\d\d/.test(opsTxt),
  }
}

// 回归：正常日更 6000 时仍要算出日期
await setDaily(page, 100, 6000)
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('项目库'), null, { timeout: 60000 })
await page.evaluate(() => { location.hash = '#/ops' })
await page.waitForTimeout(1600)
const okTxt = await page.evaluate(() => document.body.innerText)
await shot(page, 'p207-ops-normal')
R.checks.normal = { hasFinish: okTxt.includes('预计完本'), years: years(okTxt), unset: okTxt.includes('还没设日更字数') }
console.log(JSON.stringify(R, null, 2))
await browser.close()

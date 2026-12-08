import { launch, BASE, shot } from './lib.mjs'
import { seed, setCurrent } from './data.mjs'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve(import.meta.dirname, 'results')
fs.mkdirSync(OUT, { recursive: true })
const R = { pages: {}, errors: [] }
const { browser, page } = await launch()
page.on('pageerror', (e) => R.errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') R.errors.push('console: ' + m.text()) })

await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.body.innerText.includes('小说工坊'))
const seeded = await seed(page, { books: 1, chapters: 300 })
await setCurrent(page, seeded.projectIds[0])
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('h1')

const routes = [
  ['setup', '选题'],
  ['verify', '验证'],
  ['direction', '方向'],
  ['setting', '设定'],
  ['characters', '人物谱系'],
  ['outline', '大纲'],
  ['foreshadows', '伏笔簿'],
  ['chapters', '细纲'],
  ['manuscript', '正文'],
  ['ops', '运营'],
  ['revision', '修订'],
  ['ai', 'AI 辅助'],
]

for (const [hash, name] of routes) {
  const t0 = Date.now()
  await page.evaluate((h) => { location.hash = h }, '#/' + hash)
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 60000 })
  await page.waitForTimeout(700)
  const info = await page.evaluate(() => {
    const main = document.querySelector('main')
    return {
      text: (main?.innerText || '').slice(0, 700),
      inputs: main ? main.querySelectorAll('input, textarea, select').length : 0,
      buttons: main ? main.querySelectorAll('button').length : 0,
      tables: main ? main.querySelectorAll('table').length : 0,
      svgs: main ? main.querySelectorAll('svg').length : 0,
      canvases: main ? main.querySelectorAll('canvas').length : 0,
      emptyState: /还没有|没有内容|空/.test((main?.innerText || '').slice(0, 400)),
    }
  })
  R.pages[hash] = { name, ms: Date.now() - t0, ...info }
  await shot(page, 'walk-' + hash)
}

fs.writeFileSync(path.join(OUT, 'walk.json'), JSON.stringify(R, null, 2))
console.log(JSON.stringify(R.pages, null, 2).slice(0, 6000))
console.log('ERRORS', R.errors)
await browser.close()

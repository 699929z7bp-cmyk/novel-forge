/**
 * 大纲页布局回归（批次 A / B 的验收闸门）。
 *
 * 为什么单独一支：大纲页的问题是「屏数」不是「功能」——
 * 12 卷时页面 14917px、卡片 996px、首卡在第 3.5 屏，这些只能用几何断言盯住。
 *
 * 五条断言（数字来自 docs/大纲布局审查与处理清单-2026-12-26.md §11）：
 *   1. 12 卷时 #main 总高 ≤ 3400（≈4 屏）
 *   2. 折叠态卷卡高 ≤ 72
 *   3. 第一张卷卡距页顶 ≤ 700（首屏下半就能见到卷）
 *   4. 展开 → 改卷目标 → 失焦 → 刷新，值还在（折叠不能把保存弄丢）
 *   5. 0 卷时页面不出现「分卷体检」（空态不摆一张没对象的白板）
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4321
const BASE = `http://127.0.0.1:${PORT}`
const { chromium } = await import(pathToFileURL(path.join(root, 'node_modules', 'playwright', 'index.mjs')).href)
const exe = process.env.PW_CHROME || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' })
for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE)).ok) break } catch {} await sleep(250) }
process.on('exit', () => server.kill())

const R = []
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  R.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`)
}
const hasNot = (name, text, sub) => {
  const ok = !String(text).includes(sub)
  R.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  不该出现「${sub}」`}`)
}

const browser = await chromium.launch({ headless: true, executablePath: exe })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

const seed = async () =>
  page.evaluate(async () => {
    localStorage.setItem('nf:theme', 'light')
    localStorage.setItem('nf:active-role', '作者')
    localStorage.setItem('nf:sync-token', 's-fake-token')
    localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    const now = Date.now()
    const put = (store, rows) =>
      new Promise((res) => {
        const tx = db.transaction([store], 'readwrite')
        const s = tx.objectStore(store)
        for (const row of rows) s.put(row)
        tx.oncomplete = res
      })
    await put('projects', [
      { id: 1, gid: crypto.randomUUID(), title: '青蚨记', genreGroup: '玄幻', subGenres: [], tags: [], pitch: '', channel: '男频免费', targetWords: 800000, chapterWords: 2000, dailyWords: 4000, stockWords: 0, startDate: '2026-01-01', createdAt: now, updatedAt: now },
    ])
    const ranges = [[1, 30], [31, 60], [61, 90], [91, 120], [121, 150], [151, 180], [181, 210], [211, 240], [241, 270], [271, 300], [301, 330], [331, 360]]
    const vols = ranges.map(([from, to], i) => ({
      id: i + 1, projectId: 1, index: i + 1, order: i + 1,
      title: ['青蚨入局', '账房夜火', '下元灯市', '漕帮水债', '铜山旧约', '白蘅之死', '北地盐引', '京仓空印', '一笔勾销', '沈氏复名', '九门问罪', '青蚨归海'][i],
      goal: i % 3 === 0 ? '沈砚追查青蚨钱庄的假账，必须在下元节前拿到账册。' : '',
      conflict: i % 3 === 0 ? '柳七要保钱庄，沈砚要拆钱庄。' : '',
      climax: i % 3 === 0 ? '下元灯市，账册当众烧毁。' : '',
      hook: i % 3 === 0 ? '烧掉的是抄本，真本在漕帮手里。' : '',
      fromChapter: from, toChapter: to,
      characterIds: [], sideLines: '', status: i < 2 ? '已完卷' : '规划中', tags: [], note: '',
      storyDayFrom: null, storyDayTo: null,
      createdAt: now - (12 - i) * 1000, updatedAt: now - (12 - i) * 1000,
    }))
    await put('volumes', vols)
    const chs = []
    for (let i = 1; i <= 46; i++) {
      chs.push({ id: i, projectId: 1, index: i, title: `第 ${i} 章`, goal: '', conflict: '', hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: i <= 18 ? '字'.repeat(1900) : '', status: i <= 18 ? 'done' : 'todo', storyDay: i + 2, tags: [], sideLine: '', pov: '', createdAt: now, updatedAt: now })
    }
    await put('chapters', chs)
    await put('timeline', [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ id: i, projectId: 1, order: i, name: ['青蚨钱庄开业', '沈父下狱', '柳七入行', '铜山封矿', '下元大火', '漕帮换舵', '盐引改制', '旧账重开'][i - 1], when: `卷前 ${9 - i} 年`, detail: '', effect: '', chapter: i <= 6 ? i * 4 : null, createdAt: now, updatedAt: now })))
    await put('foreshadows', [1, 2, 3, 4, 5, 6].map((i) => ({ id: i, projectId: 1, plantChapter: i * 3, content: '伏笔', planChapter: 20 + i * 3, resolved: i < 3, note: '', resolvedChapter: i < 2 ? 12 + i : null, createdAt: now, updatedAt: now })))
  })

try {
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await seed()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(1800)
  const enter = page.getByRole('button', { name: '进入工作台' })
  if (await enter.count()) { await enter.click(); await sleep(1000) }
  await page.goto(`${BASE}/#/outline`, { waitUntil: 'domcontentloaded' })
  await sleep(2600)

  const geo = await page.evaluate(() => {
    const main = document.querySelector('#main')
    const cards = [...document.querySelectorAll('#main [id^="vol-"]')]
    const base = main.getBoundingClientRect().top - main.scrollTop
    return {
      scrollH: main.scrollHeight,
      view: main.clientHeight,
      cards: cards.length,
      cardH: cards.map((c) => Math.round(c.getBoundingClientRect().height)),
      firstTop: cards.length ? Math.round(cards[0].getBoundingClientRect().top - base) : -1,
      textareas: document.querySelectorAll('#main [id^="vol-"] textarea').length,
      sectionOrder: [...document.querySelectorAll('#main section')].map((s) => (s.textContent || '').trim().slice(0, 6)),
    }
  })
  console.log('GEO', JSON.stringify(geo))
  check('12 卷都渲染', geo.cards, 12)
  check('总高 ≤ 3400', geo.scrollH <= 3400, true)
  check('折叠态卡高 ≤ 72', geo.cardH.every((h) => h <= 72), true)
  check('首卡距页顶 ≤ 700', geo.firstTop <= 700, true)
  check('默认全部收起（卡内无 textarea）', geo.textareas, 0)
  const orderOf = (kw) => geo.sectionOrder.findIndex((t) => t.startsWith(kw))
  check('三线对照排在卷列表之后', orderOf('三线对照') > orderOf('分卷大纲'), true)

  /* 展开第 1 卷 → 改卷目标 → 失焦 → 刷新 */
  await page.locator('#vol-1 button[aria-label^="展开"]').first().click()
  await sleep(400)
  const goal = page.locator('#vol-1 [data-field="goal"] textarea').first()
  await goal.waitFor({ timeout: 10000 })
  await goal.fill('改过的卷目标：下元节前必须拿到真账册。')
  await page.locator('#main h2, #main h1').first().click({ position: { x: 2, y: 2 } }).catch(() => {})
  await sleep(1200)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(2200)
  await page.locator('#vol-1 button[aria-label^="展开"]').first().click()
  await sleep(500)
  const saved = await page.locator('#vol-1 [data-field="goal"] textarea').first().inputValue()
  check('折叠态下改的字段刷新后还在', saved, '改过的卷目标：下元节前必须拿到真账册。')

  /* F1 / F3：加一卷与列表分离；筛选、展开、全选、计数在一条线上 */
  const geo2 = await page.evaluate(() => {
    const main = document.querySelector('#main')
    const box = (el) => { const r = el.getBoundingClientRect(); return { t: Math.round(r.top), m: Math.round(r.top + r.height / 2), w: Math.round(r.width), c: Math.round(r.left + r.width / 2) } }
    // 全部限定在 #main 里找：侧栏改版后导航行也带「2/9」这类计数，全局选会抓到侧栏那一个
    const search = [...document.querySelectorAll('#main input')].find((i) => /搜索/.test(i.placeholder || ''))
    const expandAll = [...document.querySelectorAll('#main button')].find((b) => b.textContent.trim() === '全部展开')
    const all = [...document.querySelectorAll('#main button')].find((b) => /^全选当前/.test(b.textContent.trim()))
    const count = [...document.querySelectorAll('#main span')].find((x) => /^\d+\/\d+$/.test(x.textContent.trim()) && x.children.length === 0)
    const addBtn = [...document.querySelectorAll('#main button')].find((b) => /^\+\s*加一卷/.test(b.textContent.trim()))
    const renum = [...document.querySelectorAll('#main button')].find((b) => /卷号/.test(b.textContent))
    return {
      search: search && box(search), expandAll: expandAll && box(expandAll), all: all && box(all), count: count && box(count),
      add: addBtn && box(addBtn), mainC: (() => { const r = main.getBoundingClientRect(); return Math.round(r.left + r.width / 2) })(),
      renum: renum ? renum.textContent.trim() : null,
    }
  })
  const tops = [geo2.search, geo2.expandAll, geo2.all, geo2.count].filter(Boolean).map((x) => x.t)
  const mids = [geo2.search, geo2.expandAll, geo2.all, geo2.count].filter(Boolean).map((x) => x.m)
  check('工具条四项同一行', tops.length === 4 && Math.max(...mids) - Math.min(...mids) <= 6, true)
  check('加一卷不再占整行', geo2.add.w < 260, true)
  check('加一卷居中', Math.abs(geo2.add.c - geo2.mainC) < 60, true)
  hasNot('卷号连续时不提示跳号', (await page.locator('#main').innerText()), '卷号有跳号')

  /* F5：造一个跳号 → 工具条出现提示 → 两次点击归一 → 提示消失、卷号回到 1..N */
  await page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
    await new Promise((res) => { const tx = db.transaction(['volumes'], 'readwrite'); tx.objectStore('volumes').delete(3); tx.oncomplete = res })
    // 一条「第 4 卷才揭露」的设定：删掉第 3 卷之后它应该跟着变成第 3 卷
    await new Promise((res) => {
      const tx = db.transaction(['worldDims'], 'readwrite')
      tx.objectStore('worldDims').put({ projectId: 1, dimension: '历史', content: '下元大火', revealVolume: 4, order: 1, createdAt: Date.now(), updatedAt: Date.now() })
      tx.oncomplete = res
    })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(2400)
  const gapBtn = page.getByRole('button', { name: /卷号有跳号|再点一次确认/ })
  check('卷号跳号时工具条给提示', await gapBtn.count(), 1)
  await gapBtn.click()
  await sleep(300)
  check('第一下只是瞄准', (await gapBtn.innerText()).trim(), '再点一次确认')
  await gapBtn.click()
  await sleep(1800)
  check('归一后提示消失', await page.getByRole('button', { name: /卷号有跳号|再点一次确认/ }).count(), 0)
  const idxAfter = await page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
    const rows = await new Promise((res) => { const r = db.transaction(['volumes']).objectStore('volumes').getAll(); r.onsuccess = () => res(r.result) })
    return rows.map((v) => v.index).sort((a, b) => a - b).join(',')
  })
  check('归一后卷号是 1..N', idxAfter, '1,2,3,4,5,6,7,8,9,10,11')
  const revealAfter = await page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('novel-forge'); r.onsuccess = () => res(r.result) })
    const rows = await new Promise((res) => { const r = db.transaction(['worldDims']).objectStore('worldDims').getAll(); r.onsuccess = () => res(r.result) })
    return rows.map((r) => r.revealVolume)
  })
  check('设定里的「第几卷解锁」跟着归一', revealAfter, [3])

  /* 0 卷空态 */
  await page.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => res(r.result)
    })
    await new Promise((res) => {
      const tx = db.transaction(['volumes'], 'readwrite')
      tx.objectStore('volumes').clear()
      tx.oncomplete = res
    })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(2400)
  const body = (await page.locator('#main').innerText()).replace(/\s+/g, ' ')
  hasNot('0 卷时不出现「分卷体检」', body, '分卷体检')
  check('0 卷时给建卷入口', /按目标字数先建\s*\d+\s*卷/.test(body), true)

  check('无未捕获运行时异常', errors, [])
} catch (e) {
  console.error('FATAL', e)
  R.push(false)
} finally {
  await browser.close()
}
const p = R.filter(Boolean).length
console.log(`\n===== ${p}/${R.length} PASS =====`)
server.kill()
await sleep(300)
process.exit(p === R.length ? 0 : 1)

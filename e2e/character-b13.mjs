/**
 * 人物页 · B13 回归（C-P2 收口）
 *
 *   1  分区 skip link：三点都在、目标存在、点了真的落进那一区且不改路由
 *   2  枢纽 top3：三个人、度数对、点一个只看他的关系，再点放开
 *   3  自定义关系类型：加「夺舍」→ 写进项目行 → 这条关系用上 → 刷新后还在
 *   4  弧线卡三列：title 给全量、两行夹住不硬截
 *   5  批量导长图：勾 3 张 → 一张 PNG，文件名带 ×3
 *   6  0 人：图区短路成说明卡（不再空占 340px），「去加人」落在档案区
 *   7  960：不横向溢出、无 JS 报错
 *
 * 跑法：先 npm run build，再 node e2e/character-b13.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4248)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { cwd: root, stdio: 'ignore' },
)
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}
process.on('exit', () => !server.killed && server.kill())

const fail = []
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `: ${extra}` : ''}`)
  if (!cond) fail.push(name)
}

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 }, acceptDownloads: true })
await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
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
      const tx = db.transaction(['projects', 'chapters', 'characters', 'relations'], 'readwrite')
      const proj = (id, title) =>
        tx.objectStore('projects').put({
          id, gid: crypto.randomUUID(), title, genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
          channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
          startDate: '2026-01-01', createdAt: now, updatedAt: now,
        })
      proj(1, 'B13 收口')
      proj(2, 'B13 空项目')
      for (let i = 1; i <= 3; i++) {
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '',
          hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: `第${i}章正文。`,
          status: 'draft', createdAt: now, updatedAt: now,
        })
      }
      const cast = [
        [1, '周岚', '主角', '查清父亲到底死在谁手上，这件事不能让任何人替我决定', '每问一次真相，母亲就少一个亲人'],
        [2, '顾长风', '主要对手', '', ''],
        [3, '沈砚', '助力者', '', ''],
        [4, '白七', '情感线', '', ''],
        [5, '崔无咎', '终极对手', '', ''],
        [6, '苏合', '助力者', '', ''],
      ]
      for (const [id, name, role, want, obstacle] of cast) {
        tx.objectStore('characters').put({
          id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role,
          appearance: '', personality: '', want, obstacle, background: '',
          relationCurve: want ? '从查真相到承认自己也在骗人' : '',
          catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: id <= 3 ? id : null,
          order: id, createdAt: now, updatedAt: now,
        })
      }
      const rels = [
        [1, 1, 2, '盟友', 1],
        [2, 1, 3, '师徒', 1],
        [3, 1, 4, '暗恋', 2],
        [4, 2, 3, '盟友', 2],
        [5, 2, 5, '上下级', 3],
      ]
      for (const [id, fromId, toId, type, sinceChapter] of rels) {
        tx.objectStore('relations').put({
          id, gid: crypto.randomUUID(), projectId: 1, fromId, toId, type, sinceChapter, note: '',
          createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.querySelectorAll('[id^="nf-char-"]').length >= 6, { timeout: 20000 })
await sleep(900)

/* ---------- 1 分区 skip link ---------- */
const skip = page.locator('[data-testid="nf-skip"]')
ok('分区跳转条有 3 个入口', (await skip.locator('a').count()) === 3, String(await skip.locator('a').count()))
ok('三个目标都在 DOM 里', (await page.locator('#nf-sec-graph').count()) === 1 && (await page.locator('#nf-sec-archive').count()) === 1 && (await page.locator('#nf-sec-relations').count()) === 1)
const skipHrefs = await skip.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))
ok(
  '顺序跟页面一致：图 → 关系 → 档案',
  skipHrefs.join(',') === '#nf-sec-graph,#nf-sec-relations,#nf-sec-archive',
  skipHrefs.join(','),
)
const skipBoxIdle = await skip.boundingBox()
ok('不聚焦时不占版面（sr-only，960 才保得住弧线门槛）', skipBoxIdle == null || skipBoxIdle.width <= 1, JSON.stringify(skipBoxIdle))
await page.locator('[data-testid="nf-skip-archive"]').focus()
await sleep(400)
const skipBoxFocus = await skip.boundingBox()
ok('一聚焦就浮出来（宽 > 200px）', skipBoxFocus != null && skipBoxFocus.width > 200, JSON.stringify(skipBoxFocus))
const archiveHashBefore = await page.evaluate(() => location.hash)
await page.locator('[data-testid="nf-skip-archive"]').press('Enter')
await sleep(700)
const landed = await page.evaluate(() => ({
  active: document.activeElement?.id ?? '',
  hash: location.hash,
  top: document.querySelector('main')?.scrollTop ?? window.scrollY,
  route: document.querySelector('main') ? 'main' : 'doc',
}))
ok('点了之后焦点落在档案区', landed.active === 'nf-sec-archive', landed.active)
ok('路由没被改成 #nf-sec-archive', landed.hash === archiveHashBefore, `${archiveHashBefore} → ${landed.hash}`)
ok('页面真的滚下去了', landed.top > 200, String(landed.top))

/* ---------- 2 枢纽 top3 ---------- */
const hubBtns = page.locator('[data-testid="nf-hubs"] button')
const hubCount = await hubBtns.count()
ok('枢纽报 top3（不再只报第一名）', hubCount === 3, String(hubCount))
const hubTexts = []
for (let i = 0; i < hubCount; i++) hubTexts.push((await hubBtns.nth(i).innerText()).replace(/\s+/g, ''))
ok('第一名是顾长风 3 条（同分按拼音）', /^顾长风3/.test(hubTexts[0]), hubTexts.join(' | '))
ok('第二名周岚 3 条、第三名沈砚 2 条', /^周岚3/.test(hubTexts[1]) && /^沈砚2/.test(hubTexts[2]), hubTexts.join(' | '))
await hubBtns.first().click()
await sleep(600)
const relHead = (await page.locator('#nf-sec-relations').innerText()).replace(/\s+/g, ' ')
ok('点枢纽 → 关系区只看他', /只看\s*顾长风\s*的关系/.test(relHead), relHead.slice(0, 60))
await hubBtns.first().click()
await sleep(400)
ok('再点一次放开', !/只看\s*顾长风\s*的关系/.test((await page.locator('#nf-sec-relations').innerText()).replace(/\s+/g, ' ')))

/* ---------- 3 自定义关系类型 ---------- */
const typeSelect = page.locator('select[aria-label="关系类型"]').first()
const optsBefore = await typeSelect.locator('option').allInnerTexts()
ok('类型下拉里预设 8 种 + 自定义入口（标签压到 4 个字）', optsBefore.length === 9 && optsBefore.includes('自定义…'), optsBefore.join('/'))
await typeSelect.selectOption('__custom__')
await sleep(400)
ok('选「自定义…」张开一行输入（不改数据）', (await page.locator('[data-testid="nf-rel-type-new"]').count()) === 1)
ok('下拉本身还停在原来的类型上', (await typeSelect.inputValue()) === '盟友', await typeSelect.inputValue())
await page.locator('[aria-label="新关系类型名"]').fill('夺舍')
await page.locator('[data-testid="nf-rel-type-save"]').click()
await sleep(900)
const saved = await page.evaluate(
  () =>
    new Promise((res) => {
      const r = indexedDB.open('novel-forge')
      r.onsuccess = () => {
        const db = r.result
        const g = db.transaction(['projects']).objectStore('projects').get(1)
        g.onsuccess = () => res({ types: g.result?.relationTypes ?? null })
      }
    }),
)
ok('类型写进项目行（relationTypes 跟着书走）', Array.isArray(saved.types) && saved.types.includes('夺舍'), JSON.stringify(saved.types))
ok('这一条关系直接用上「夺舍」', (await typeSelect.inputValue()) === '夺舍', await typeSelect.inputValue())
ok('输入行用完就收起来', (await page.locator('[data-testid="nf-rel-type-new"]').count()) === 0)

await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.querySelectorAll('[data-testid="nf-arc-card"]').length > 0, { timeout: 20000 })
await sleep(900)
const optsAfter = await page.locator('select[aria-label="关系类型"]').first().locator('option').allInnerTexts()
ok('刷新后「夺舍」还在下拉里', optsAfter.includes('夺舍'), optsAfter.join('/'))
ok('关系这条也还记着「夺舍」', (await page.locator('select[aria-label="关系类型"]').first().inputValue()) === '夺舍')
const filterTypes = await page.locator('select[aria-label="按关系类型筛选"] option').allInnerTexts()
ok('筛选下拉同步出现「夺舍」', filterTypes.includes('夺舍'), filterTypes.join('/'))

/* ---------- 4 弧线卡一人一行（0.5.1 批次 B：三列正文已删） ---------- */
const firstCard = page.locator('[data-testid="nf-arc-card"]').first()
await firstCard.scrollIntoViewIfNeeded()
await sleep(300)
const row = await firstCard.evaluate((el) => {
  const range = el.querySelector('[data-testid="nf-arc-range"]')
  return {
    h: Math.round(el.getBoundingClientRect().height),
    grid3: el.querySelectorAll('.grid-cols-3').length,
    clamp2: [...el.querySelectorAll('*')].filter((n) => getComputedStyle(n).webkitLineClamp === '2').length,
    range: (range?.textContent ?? '').trim(),
    rangeTitle: range?.getAttribute('title') ?? '',
    name: (el.querySelector('.font-medium')?.textContent ?? '').trim(),
    text: el.textContent.replace(/\s+/g, ' ').trim(),
  }
})
ok('弧线卡不再用三列正文', row.grid3 === 0 && row.clamp2 === 0, JSON.stringify({ grid3: row.grid3, clamp2: row.clamp2 }))
ok('一人一行不超过 52px', row.h <= 52, `${row.h}px`)
ok('行内留着名字', row.name.length > 0, row.name)
ok('行尾给章区间 + 悬停解释', row.range.length > 0 && row.rangeTitle.length > 0, `${row.range} | ${row.rangeTitle}`)
ok('来源徽章排在名字前面', row.text.indexOf('正文首现') === 0 || row.text.indexOf('正文未出现') === 0, row.text.slice(0, 24))

/* ---------- 5 批量导长图 ---------- */
await page.getByRole('button', { name: '批量选择' }).click()
await sleep(500)
for (const name of ['周岚', '顾长风', '沈砚']) {
  await page.locator(`input[aria-label="选择${name}"]`).first().check()
  await sleep(150)
}
const bulkBtn = page.locator('[data-testid="nf-bulk-cards"]')
ok('勾 3 张后出现「导出 3 张卡（长图）」', (await bulkBtn.count()) === 1 && /导出\s*3\s*张卡/.test(await bulkBtn.innerText()), await bulkBtn.innerText().catch(() => ''))
const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), bulkBtn.click()])
const fname = download.suggestedFilename()
ok('长图文件名带张数（人物卡 ×3.png）', /人物卡\s*×\s*3\.png/.test(fname), fname)
const size = await download.createReadStream().then(
  (s) =>
    new Promise((res) => {
      let n = 0
      s.on('data', (b) => (n += b.length))
      s.on('end', () => res(n))
    }),
)
ok('长图文件不是空的（> 30KB）', size > 30000, `${size} bytes`)
await page.getByRole('button', { name: '批量选择' }).click()
await sleep(300)

/* ---------- 7 960 ---------- */
await page.setViewportSize({ width: 960, height: 620 })
await sleep(800)
await page.locator('[data-testid="nf-arc-card"]').first().scrollIntoViewIfNeeded()
const ov = await page.evaluate(() => {
  const m = document.querySelector('main') ?? document.documentElement
  return { main: m.scrollWidth - m.clientWidth, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth }
})
ok('960 横向不溢出', ov.main <= 0 && ov.doc <= 0, JSON.stringify(ov))
const row960 = await page.locator('[data-testid="nf-arc-card"]').first().evaluate((el) => ({
  h: Math.round(el.getBoundingClientRect().height),
  over: el.scrollWidth - el.clientWidth,
}))
ok('960 下一人一行还是不超过 52px', row960.h <= 52, `${row960.h}px`)
ok('960 下这一行自己不横向溢出', row960.over <= 1, String(row960.over))

/* ---------- 6 0 人空态 ---------- */
await page.evaluate(() => {
  localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 2 }, version: 0 }))
})
await page.setViewportSize({ width: 1280, height: 840 })
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(1600)
const empty = page.locator('[data-testid="nf-graph-empty"]')
ok('0 人时图区换成说明卡', (await empty.count()) === 1)
ok('0 人时不再画空图（没有 svg 关系图）', (await page.locator('svg[data-testid="nf-rel-graph"]').count()) === 0)
const emptyBox = await empty.boundingBox()
ok('说明卡不再空占 340px（< 200px）', emptyBox != null && emptyBox.height < 200, String(emptyBox?.height))
await empty.getByRole('link', { name: '去加人' }).click()
await sleep(600)
const landedEmpty = await page.evaluate(() => document.activeElement?.id ?? '')
ok('「去加人」落在人物档案区', landedEmpty === 'nf-sec-archive', landedEmpty)

ok('页面没有 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)

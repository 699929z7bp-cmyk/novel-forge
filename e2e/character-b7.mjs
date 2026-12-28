/**
 * 人物页 · B7 回归（C-P1-1 / C-P1-2 / C-P1-11）
 *
 *   1  关系区多了三种看法：全部 / 只看硬伤 / 未标章，数字直接写在 chip 上
 *   2  只看硬伤 = 体检条那枚数字的同一份 relationLint（自连 / 悬空 / 重复）
 *   3  未标章 = 没记建立章的关系（图上只标类型，等于这条边没有时间位置）
 *   4  类型下拉：师徒 / 对立 / …，能和上面两个筛叠加
 *   5  筛到 0 条时说清是「被筛掉了」而不是「关系没了」，并给一键清除
 *   6  章号超过这本书的章数：输入框变 warn + 一行明说「这本书只有 N 章」
 *   7  关系说明 80 字上限 + 实时计数
 *   8  体检条「三件套齐全」变按钮：点一下档案区只看没写全的人
 *   9  体检条「关系硬伤 N 处」变按钮：点一下关系区切到「只看硬伤」并滚过去
 *  10  DEL-4：档案区底部那句重复的 hint 已删
 *
 * 跑法：先 npm run build，再 node e2e/character-b7.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4243)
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
const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } })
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
      const tx = db.transaction(['projects', 'chapters', 'characters', 'relations', 'volumes'], 'readwrite')
      tx.objectStore('projects').put({
        id: 1, gid: crypto.randomUUID(), title: 'B7 关系', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      // 这本书只有 3 章：章号上限要拿它当准
      for (let i = 1; i <= 3; i++) {
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '',
          hookType: '', pleasureType: '', characterIds: [], wordTarget: 2000, content: '', status: 'draft',
          createdAt: now, updatedAt: now,
        })
      }
      // 三个人：周岚三件套全空（体检条「三件套齐全 2/3」）
      const p = (id, name, role, want, obstacle, curve) => ({
        id, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role,
        appearance: '', personality: '', want, obstacle, background: '', relationCurve: curve,
        catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: id,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('characters').put(p(1, '沈砚', '主角', '活下去', '旧账', '合作'))
      tx.objectStore('characters').put(p(2, '顾长风', '主要对手', '夺位', '血缘', '对立→和解'))
      tx.objectStore('characters').put(p(3, '周岚', '助力者', '', '', ''))
      const r2 = (id, fromId, toId, type, sinceChapter, note) => ({
        id, gid: crypto.randomUUID(), projectId: 1, fromId, toId, type, sinceChapter, note,
        createdAt: now, updatedAt: now,
      })
      tx.objectStore('relations').put(r2(1, 1, 2, '对立', 1, '结了死仇'))
      tx.objectStore('relations').put(r2(2, 1, 3, '盟友', null, '暂时同路')) // 未标章
      tx.objectStore('relations').put(r2(3, 3, 99, '师徒', 2, '指向已删人物')) // 悬空：硬伤
      tx.objectStore('relations').put(r2(4, 1, 3, '盟友', 3, '重复的一条')) // 重复：硬伤
      tx.objectStore('relations').put(r2(5, 2, 3, '竞争', 2, ''))
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => /关系硬伤/.test(document.body.textContent ?? ''), { timeout: 20000 })
await page.waitForFunction(() => document.querySelectorAll('div[class*="max-h-[42vh]"] > *').length > 0, { timeout: 20000 })
await sleep(900)

const rows = () => page.evaluate(() => document.querySelectorAll('div[class*="max-h-[42vh]"] > *').length)
const chips = page.locator('[data-testid="nf-rel-filters"]')
const chip = (re) => chips.getByRole('button', { name: re })
const bodyText = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ')

/* 1. chips 三个数字 */
ok('关系区有筛选 chip 行', (await chips.count()) === 1)
const chipText = (await chips.innerText()).replace(/\s+/g, ' ')
ok('「全部 5」', /全部\s*5/.test(chipText), chipText)
ok('「只看硬伤 2」（悬空 + 重复）', /只看硬伤\s*2/.test(chipText))
ok('「未标章 1」（只有一条没记建立章）', /未标章\s*1/.test(chipText))
ok('起点：列表 5 行', (await rows()) === 5, String(await rows()))

/* 2. 只看硬伤 */
await chip(/^只看硬伤/).click()
await sleep(500)
ok('点「只看硬伤」：剩 2 行', (await rows()) === 2, String(await rows()))
ok('chip 自己 aria-pressed=true', (await chip(/^只看硬伤/).getAttribute('aria-pressed')) === 'true')
ok(
  '筛到硬伤后，上面那条「关系里有 N 处硬伤」不再重复占屏',
  !/关系里有\s*2\s*处硬伤/.test(await bodyText()),
)

/* 3. 未标章 */
await chip(/^未标章/).click()
await sleep(500)
ok('点「未标章」：剩 1 行', (await rows()) === 1, String(await rows()))
ok('未标章那行 aria-pressed 亮起', (await chip(/^未标章/).getAttribute('aria-pressed')) === 'true')

/* 4. 类型下拉 + 叠加 */
await chip(/^全部/).click()
await sleep(300)
const typeSel = page.locator('select[aria-label="按关系类型筛选"]')
await typeSel.selectOption('师徒')
await sleep(500)
ok('类型选「师徒」：1 行', (await rows()) === 1, String(await rows()))
await chip(/^只看硬伤/).click()
await sleep(400)
ok('师徒 + 只看硬伤：还是 1 行（那条师徒确实悬空）', (await rows()) === 1, String(await rows()))

/* 5. 筛到 0 条：说清是被筛掉了 */
await typeSel.selectOption('对立')
await sleep(500)
ok('对立 + 只看硬伤：0 行', (await rows()) === 0, String(await rows()))
const emptyText = await bodyText()
ok('空态说「当前筛选下没有硬伤关系」', /当前筛选下没有硬伤关系/.test(emptyText), emptyText.match(/当前筛选下[^—]{0,24}/)?.[0] ?? '')
ok('空态给「清除筛选」', (await page.getByRole('button', { name: '清除筛选' }).count()) >= 1)
await page.getByRole('button', { name: '清除筛选' }).first().click()
await sleep(600)
ok('清除筛选：回到 5 行', (await rows()) === 5, String(await rows()))
ok('类型回到「全部类型」', (await typeSel.inputValue()) === '')
ok('三个 chip 都回到未选', (await chips.locator('button[aria-pressed="true"]').count()) === 1) // 只有「全部」亮


/* 6. 批次 C（0.5.2）：死 chip 不许点 + 18 枚 chip 换成一个下拉 */
await typeSel.selectOption('对立')
await sleep(600)
const deadChip = chips.locator('button', { hasText: '只看硬伤' })
ok('这一类型下硬伤 0 条：chip 自己变灰点不动', await deadChip.isDisabled())
ok('并带 aria-disabled', (await deadChip.getAttribute('aria-disabled')) === 'true')
ok('数字仍是 0（数字和能不能点同源）', /0$/.test((await deadChip.innerText()).trim()), (await deadChip.innerText()).replace(/\s+/g, ' '))
await typeSel.selectOption('')
await sleep(500)
ok('图上「点一个人」chip 行已撤，只剩「定位人物」下拉', (await page.locator('[data-testid="nf-focus-chips"]').count()) === 0 && (await page.locator('select[aria-label="定位人物"]').count()) === 1)

/* 6. 章号上限 */
const row1 = page.locator('div[class*="max-h-[42vh]"] > *').first()
const chInput = row1.locator('input[aria-label="从第几章开始"]')
ok('章号输入框 max = 这本书的章数 3', (await chInput.getAttribute('max')) === '3', String(await chInput.getAttribute('max')))
await chInput.fill('99')
await sleep(600)
ok('填 99：aria-invalid=true', (await chInput.getAttribute('aria-invalid')) === 'true')
ok('并明说「这本书只有 3 章」', /这本书只有 3 章/.test(await bodyText()))
const ringBox = await chInput.evaluate((el) => getComputedStyle(el.parentElement).boxShadow)
ok('输入框那格有 warn 描边（不是只写句话）', ringBox !== 'none' && /rgb/.test(ringBox), ringBox.slice(0, 60))
await chInput.fill('1')
await sleep(500)
ok('填回 1：警告消失', !/这本书只有 3 章/.test(await bodyText()))

/* 7. 说明 80 字 + 计数 */
const note = row1.locator('input[aria-label="关系说明"]')
ok('说明框 maxlength=80', (await note.getAttribute('maxlength')) === '80')
const cnt0 = (await row1.innerText()).match(/\d+\/80/)?.[0]
ok('说明框带实时计数', Boolean(cnt0), String(cnt0))
await note.fill('一'.repeat(100))
await sleep(400)
const val = await note.inputValue()
ok('填 100 字被截到 80', val.length === 80, String(val.length))
ok('计数跟着到 80/80', /80\/80/.test(await row1.innerText()))
await note.fill('结了死仇')
await sleep(400)

/* 8. 三件套变按钮 */
const three = page.getByRole('button', { name: /^三件套齐全/ })
ok('「三件套齐全」是可点的按钮', (await three.count()) === 1)
await three.scrollIntoViewIfNeeded()
await three.click()
await sleep(900)
const cards = await page.$$eval('[id^="nf-char-"]', (els) => els.map((e) => e.id))
ok('点它：档案区只剩三件套没写全的人（周岚）', cards.length === 1 && cards[0] === 'nf-char-3', JSON.stringify(cards))
ok('并有一条说明在看什么', /只看三件套没写全的\s*1\s*人/.test(await bodyText()))
await three.click()
await sleep(700)
ok('再点一次：放开，回到 3 张', (await page.$$eval('[id^="nf-char-"]', (e) => e.length)) === 3)

/* 9. 关系硬伤变按钮 */
const issueBtn = page.getByRole('button', { name: /^关系硬伤\s*2\s*处/ })
ok('「关系硬伤 2 处」是可点的按钮', (await issueBtn.count()) === 1)
await issueBtn.scrollIntoViewIfNeeded()
await issueBtn.click()
await sleep(900)
ok('点它：关系区切到「只看硬伤」', (await chip(/^只看硬伤/).getAttribute('aria-pressed')) === 'true')
ok('列表同步剩 2 行', (await rows()) === 2, String(await rows()))
const box = await chips.boundingBox()
ok('并且滚到关系区（chip 行落在视口内）', Boolean(box) && box.y > 0 && box.y < 840, box ? String(Math.round(box.y)) : 'null')

/* 10. DEL-4 */
ok('DEL-4：底部重复的 hint 已删', !/人物建好再去上面连关系/.test(await bodyText()))

/* 11. 960 不横向溢出 */
await page.setViewportSize({ width: 960, height: 620 })
await sleep(800)
const ov = await page.evaluate(() => {
  const el = document.querySelector('main') ?? document.documentElement
  const doc = document.documentElement
  return { main: el.scrollWidth - el.clientWidth, doc: doc.scrollWidth - doc.clientWidth }
})
ok('960 横向不溢出', ov.main <= 0 && ov.doc <= 0, JSON.stringify(ov))

ok('页面没有 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)

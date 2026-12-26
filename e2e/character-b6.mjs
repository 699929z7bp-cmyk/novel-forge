/**
 * 人物页 · B6 回归（C-P0-6 规模失控 + C-P1-12 骨架）
 *
 *   1  30 人进来：30 张卡全收起（aria-expanded=false × 30、展开 0），不再一屏 47 页
 *   2  规模数字：挂载输入框 ≤ 120、整页 scrollHeight < 12000（改前 645 个控件 / 34208）
 *   3  单张卡点标题能展开：aria-expanded=true、字段标签出来；再点回去
 *   4  工具条：当前展开 N 张 是活的数字；「全部展开」「全部收起」一步到位
 *   5  窗口化：60 人只挂前 40 张 + 尾部「已显示 40 / 60」，点一下补满
 *   6  换筛选后窗口回到第一屏，不留「筛完还挂着 40 张」的尾巴
 *   7  吸顶功能位索引：滚到第 20 张卡时它还贴在顶上，点一下等于选了那个功能位
 *   8  关系区分页：20 条关系默认只排 10 条 + 「显示 10 / 共 20 条」
 *   9  收起态不挂一列红字「删除」：鼠标没指到的时候是透明的
 *  10  骨架屏长成卡片的形状（3 张卡的高度，不是一条 96px 横杠）
 *
 * 跑法：先 npm run build，再 node e2e/character-b6.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4242)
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
        id: 1, gid: crypto.randomUUID(), title: 'B6 规模', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      // 30 个人：六个功能位各 5 个，饱和到「超配」
      const roles = ['主角', '主要对手', '终极对手', '助力者', '情感线', '对照组']
      for (let i = 1; i <= 30; i++) {
        tx.objectStore('characters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, name: `人物${String(i).padStart(2, '0')}`, aliases: [],
          role: roles[(i - 1) % 6], appearance: '', personality: '', want: `想要第${i}件东西`, obstacle: `障碍${i}`,
          background: '', relationCurve: '合作', catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: i,
          createdAt: now, updatedAt: now,
        })
      }
      // 20 条关系：够撑出「显示 10 / 共 20 条」
      for (let i = 0; i < 20; i++) {
        tx.objectStore('relations').put({
          id: i + 1, gid: crypto.randomUUID(), projectId: 1, fromId: (i % 15) + 1, toId: (i % 15) + 16,
          type: i % 3 === 0 ? '对立' : '盟友', sinceChapter: i + 1, note: `备注${i}`,
          createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)

const openPage = async () => {
  await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => /人物档案/.test(document.body.textContent ?? ''), { timeout: 20000 })
  await page.waitForFunction(() => document.querySelectorAll('[id^="nf-char-"]').length > 0, { timeout: 20000 })
  await sleep(800)
}
await openPage()

const cards = page.locator('[id^="nf-char-"]')
// B9 起卡片正文里还有 5 个字段小节也带 aria-expanded，这里只量「卡头折叠按钮」那一个：
// 它带 aria-label（「展开/折叠「人名」」），小节按钮没有
const states = () =>
  page.$$eval(
    '[id^="nf-char-"] button[aria-expanded][aria-label]',
    (els) => els.map((e) => e.getAttribute('aria-expanded')),
  )
const bodyText = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ')
const scale = () =>
  page.evaluate(() => {
    const sc = document.querySelector('main') ?? document.documentElement
    return {
      cards: document.querySelectorAll('[id^="nf-char-"]').length,
      inputs: document.querySelectorAll('input, textarea, select').length,
      scroll: Math.max(sc.scrollHeight, document.documentElement.scrollHeight),
    }
  })

/* 1. 默认全收起 */
ok('30 人进来就是 30 张卡', (await cards.count()) === 30, String(await cards.count()))
const st0 = await states()
ok('30 张全是 aria-expanded=false', st0.length === 30 && st0.every((v) => v === 'false'), st0.join(','))
ok('一张都没有默认展开', st0.filter((v) => v === 'true').length === 0)

/* 2. 规模数字 */
const s0 = await scale()
ok('挂载输入框 ≤ 120（改前 645）', s0.inputs <= 120, String(s0.inputs))
ok('整页 scrollHeight < 12000（改前 34208）', s0.scroll < 12000, String(s0.scroll))

/* 3. 单卡展开 */
await page.locator('#nf-char-1').getByText('人物01').click()
await sleep(400)
ok('点标题：这张卡 aria-expanded=true', (await page.locator('#nf-char-1 button[aria-expanded][aria-label]').first().getAttribute('aria-expanded')) === 'true')
const t1 = await page.locator('#nf-char-1').innerText()
ok('字段标签跟着出来（想要什么 / 阻碍是什么）', /想要什么/.test(t1) && /阻碍是什么/.test(t1), t1.replace(/\s+/g, ' ').slice(0, 120))
ok('其余 29 张还收着', (await states()).filter((v) => v === 'false').length === 29)
await page.locator('#nf-char-1').getByText('人物01').click()
await sleep(300)
ok('再点标题：收回去', (await page.locator('#nf-char-1 button[aria-expanded][aria-label]').first().getAttribute('aria-expanded')) === 'false')

/* 4. 工具条 */
const status = page.getByRole('status').first()
ok('工具条写「当前展开 0 张」', /当前展开\s*0\s*张/.test((await status.innerText()).replace(/\s+/g, ' ')), await status.innerText())
ok('全收起没东西可收 → 禁用', await page.getByRole('button', { name: '全部收起' }).isDisabled())
await page.getByRole('button', { name: '全部展开' }).click()
await sleep(700)
const stAll = await states()
ok('全部展开：30 张都开', stAll.length === 30 && stAll.every((v) => v === 'true'), stAll.join(','))
ok('工具条数字变 30', /当前展开\s*30\s*张/.test((await status.innerText()).replace(/\s+/g, ' ')), await status.innerText())
await page.getByRole('button', { name: '全部收起' }).click()
await sleep(500)
ok('全部收起：回到 0', (await states()).every((v) => v === 'false'))

/* 5. 窗口化：补 30 个人到 60，只挂前 40 张 */
await page.evaluate(async () => {
  await new Promise((res) => {
    const r = indexedDB.open('novel-forge')
    r.onsuccess = () => {
      const db = r.result
      const now = Date.now()
      const tx = db.transaction(['characters'], 'readwrite')
      for (let i = 31; i <= 60; i++) {
        tx.objectStore('characters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, name: `人物${String(i).padStart(2, '0')}`, aliases: [],
          role: ['主角', '主要对手', '终极对手', '助力者', '情感线', '对照组'][(i - 1) % 6],
          appearance: '', personality: '', want: '活着', obstacle: '旧账',
          background: '', relationCurve: '合作', catchphrase: '', keepsake: '', faction: '', arc: '', firstChapter: i,
          createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  })
})
await openPage()
ok('60 人但只挂 40 张卡', (await cards.count()) === 40, String(await cards.count()))
const bt = await bodyText()
ok('尾部写「已显示 40 / 60」', /已显示\s*40\s*\/\s*60/.test(bt), bt.match(/已显示[^张]{0,16}/)?.[0] ?? '')
await page.getByRole('button', { name: /再显示\s*20\s*张/ }).click()
await sleep(700)
ok('点一下补满 60 张', (await cards.count()) === 60, String(await cards.count()))
ok('补满后尾部提示消失', !/已显示\s*\d+\s*\/\s*60/.test(await bodyText()))

/* 6. 换筛选：窗口回到第一屏 */
const sel = page.locator('select[aria-label="按功能位筛选"]')
await sel.selectOption('主角')
await sleep(700)
const nRole = await cards.count()
ok('筛「主角」：只剩 10 张（60/6）', nRole === 10, String(nRole))
ok('筛选结果不留「已显示」尾巴', !/已显示\s*\d+\s*\/\s*10/.test(await bodyText()))

/* 7. 吸顶功能位索引 */
const idx = page.locator('[data-testid="nf-role-index"]')
ok('功能位索引存在', (await idx.count()) === 1)
await sel.selectOption('')
await sleep(600)
// 滚到第 20 张卡的位置：索引条应该还贴在视口顶上
await page.locator('#nf-char-20').scrollIntoViewIfNeeded()
await sleep(600)
const box = await idx.boundingBox()
const card20 = await page.locator('#nf-char-20').boundingBox()
ok('滚到第 20 张卡时索引条还在视口里', Boolean(box) && box.y < 120, box ? String(Math.round(box.y)) : 'null')
ok('而且贴在卡片上方（没被内容盖过去）', Boolean(box) && Boolean(card20) && box.y <= card20.y, box && card20 ? `${Math.round(box.y)} / ${Math.round(card20.y)}` : '')
const chip = idx.getByRole('button', { name: /^主要对手/ })
await chip.click()
await sleep(700)
ok('点索引上的「主要对手」= 筛到主要对手', (await cards.count()) === 10, String(await cards.count()))
ok('索引上的 chip 自己亮了', (await chip.getAttribute('aria-pressed')) === 'true')

/* 8. 关系区按类型分组（0.1.85 起取代「再显示 10 条」翻页）
   20 条线（盟友 13 / 对立 7）超过一页，就该分成两组：组头写条数，默认只展开最大的那组。 */
const relRows = () =>
  page.evaluate(() => document.querySelectorAll('[data-testid="nf-rel-group-body"] > *').length)
const heads = page.locator('[data-testid="nf-rel-group"]')
ok('线多到一页装不下：按类型分成 2 组', (await heads.count()) === 2, String(await heads.count()))
const headTexts = (await heads.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
ok('组头写条数：盟友 13 条在前、对立 7 条在后', /盟友 13 条/.test(headTexts[0] ?? '') && /对立 7 条/.test(headTexts[1] ?? ''), JSON.stringify(headTexts))
ok('条数多的那组默认展开', (await heads.nth(0).getAttribute('aria-expanded')) === 'true')
ok('另一组默认收着', (await heads.nth(1).getAttribute('aria-expanded')) === 'false')
ok('只排了展开那一组的 13 行', (await relRows()) === 13, String(await relRows()))
await heads.nth(1).click()
await sleep(600)
ok('点开「对立」：20 行都在', (await relRows()) === 20, String(await relRows()))
ok('点开后那组的 aria-expanded 翻成 true', (await heads.nth(1).getAttribute('aria-expanded')) === 'true')
const footBar = page.locator('[data-testid="nf-rel-groups-foot"]')
await footBar.getByRole('button', { name: '收起全部' }).click()
await sleep(500)
ok('一键全收：一行不剩，只剩组头', (await relRows()) === 0, String(await relRows()))
ok('收完后按钮变成「展开全部」', (await footBar.getByRole('button', { name: '展开全部' }).count()) === 1)
await footBar.getByRole('button', { name: '展开全部' }).click()
await sleep(600)
ok('一键全开：20 行都在', (await relRows()) === 20, String(await relRows()))
const footGroups = await footBar.innerText()
ok('底部写清总数与类数', /共 20 条 · 2 类/.test(footGroups.replace(/\s+/g, ' ')), footGroups.replace(/\s+/g, ' '))

/* 9. 收起态不挂一列红字「删除」 */
const delOpacity = await page.evaluate(() => {
  const card = [...document.querySelectorAll('[id^="nf-char-"]')].find((c) => c.id !== 'nf-char-1')
  // 0.1.99 起删除按钮收成 28px 的 ✕（宽度固定，悬停显形不再挤动右侧），改按 aria-label 认
  const btn = [...(card?.querySelectorAll('button') ?? [])].find((b) => (b.getAttribute('aria-label') ?? '').startsWith('删除「'))
  return btn ? getComputedStyle(btn).opacity : 'missing'
})
ok('收起态「删除」默认透明（悬停才露）', delOpacity === '0', delOpacity)

/* 10. 骨架长成卡片的样子（C-P1-12）
   useLiveQuery 有缓存，翻页回来根本不会再渲染骨架；骨架只在冷启动那一帧出现，
   而且短到用 querySelector 去抓必然抓空。所以在页面里挂一个 MutationObserver，
   骨架一露面就把它的高度记下来（等一帧，量的是排版后的高度）。*/
await page.addInitScript(() => {
  window.__skel = []
  const obs = new MutationObserver(() => {
    for (const el of document.querySelectorAll('[aria-label="还在读这一栏"]')) {
      if (el.__seen) continue
      el.__seen = true
      requestAnimationFrame(() => {
        const snap = () => window.__skel.push({ h: Math.round(el.getBoundingClientRect().height), kids: el.children.length })
        snap()
        requestAnimationFrame(snap)
      })
    }
  })
  // initScript 在 document_start 就跑，那时 documentElement 还没有；观察 document 本身即可
  obs.observe(document, { childList: true, subtree: true })
})
await page.reload({ waitUntil: 'commit' })
await page.waitForFunction(() => document.querySelectorAll('[id^="nf-char-"]').length > 0, { timeout: 20000 })
await sleep(400)
const skel = await page.evaluate(() => window.__skel ?? [])
/* 冷启动那一帧常常还没套上样式（量到整页 3336px / 4 个子块，2026-12-23 门禁偶发），
   所以连量两帧，取「最像骨架」的那一次：三张卡、200–800px 之间 */
const good = skel.find((s) => s.kids === 3 && s.h > 200 && s.h < 800)
const skelH = good ? good.h : (skel.length ? skel[0].h : -1)
const skelCards = good ? good.kids : (skel.length ? skel[0].kids : 0)
ok('骨架出现过（冷启动那一帧）', skel.length > 0, JSON.stringify(skel.slice(0, 3)))
ok('骨架是三张卡的形状（>200px，改前 96px 横杠）', skelH > 200 && skelH < 800, String(skelH))
ok('骨架正好三张卡', skelCards === 3, String(skelCards))

/* 11. 最小窗口 960×620：收起态 + 吸顶索引条都不许横向溢出 */
await page.setViewportSize({ width: 960, height: 620 })
await sleep(800)
const ov = await page.evaluate(() => {
  const el = document.querySelector('main') ?? document.documentElement
  const doc = document.documentElement
  return { main: el.scrollWidth - el.clientWidth, doc: doc.scrollWidth - doc.clientWidth }
})
ok('960 收起态横向不溢出', ov.main <= 0 && ov.doc <= 0, JSON.stringify(ov))
const idx960 = await page.locator('[data-testid="nf-role-index"]').boundingBox()
ok('960 索引条完整落在窗口内', Boolean(idx960) && idx960.x >= 0 && idx960.x + idx960.width <= 960, idx960 ? `${Math.round(idx960.x)}+${Math.round(idx960.width)}` : 'null')

ok('页面没有 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)

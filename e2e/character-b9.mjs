/**
 * 人物页 · B9 回归（C-P1-6 / C-P1-7 / C-P1-10）
 *
 *   1  档案卡分 5 个小节：三件套置顶、默认展开，其余四节默认收起（868px → 三百多）
 *   2  三件套没写的人，那一格出黄框 + 「必填」，组头报「缺 N 项必填」
 *   3  写完一项，黄框当场消失
 *   4  卡头「出场 2 章」徽章：点开列章号，点一条跳到那一章；没挂章的人显示「未挂章」
 *   5  档案排序选择器：手动 / 功能位 / 首现章 / 姓名；↑↓ 只在手动排序下出现
 *   6  批量选择：全选当前 30 张 → 已选 30 → 清空
 *   7  960×620 不横向溢出、无 JS 报错
 *
 * 跑法：先 npm run build，再 node e2e/character-b9.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4245)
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

const ROLES = ['助力者', '主角', '主要对手', '情感线', '对照组', '终极对手']

await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async (roles) => {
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
        id: 1, gid: crypto.randomUUID(), title: 'B9 分组', genreGroup: '仙侠', subGenres: [], tags: [], pitch: '',
        channel: '男频免费', targetWords: 600000, chapterWords: 2000, dailyWords: 4000, stockWords: 0,
        startDate: '2026-01-01', createdAt: now, updatedAt: now,
      })
      // 章卡的「本章登场」：人物01 挂 1、2 章；人物02 挂 2、3 章；人物03 挂 3 章；其余没挂
      const cast = [[1], [1, 2], [2, 3]]
      for (let i = 1; i <= 3; i++) {
        tx.objectStore('chapters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, index: i, title: `第${i}章`, goal: '', conflict: '',
          hookType: '', pleasureType: '', characterIds: cast[i - 1], wordTarget: 2000,
          content: `第${i}章。人物0${i}推门进来，把刀放在桌上。`, status: 'draft', createdAt: now, updatedAt: now,
        })
      }
      for (let i = 1; i <= 30; i++) {
        const name = `人物${String(i).padStart(2, '0')}`
        // 01 三件套齐全（用来验「3/3 不缺」）；03 全空（用来验黄框）；05 差一项
        const filled = i === 3 ? 0 : i === 5 ? 2 : 3
        tx.objectStore('characters').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, name, aliases: [], role: roles[(i - 1) % roles.length],
          appearance: '', personality: '', want: filled > 0 ? '想要活下来' : '', obstacle: filled > 1 ? '旧账' : '',
          background: '', relationCurve: filled > 2 ? '合作→对立' : '', catchphrase: '', keepsake: '', faction: '',
          arc: '', firstChapter: i <= 12 ? i : null, createdAt: now, updatedAt: now,
        })
      }
      for (let i = 1; i <= 20; i++) {
        tx.objectStore('relations').put({
          id: i, gid: crypto.randomUUID(), projectId: 1, fromId: (i % 30) + 1, toId: ((i + 3) % 30) + 1,
          type: i % 4 === 0 ? '对立' : i % 3 === 0 ? '竞争' : '盟友', sinceChapter: i % 3 === 0 ? null : i,
          note: '', createdAt: now, updatedAt: now,
        })
      }
      tx.oncomplete = res
    }
  })
}, ROLES)
await page.reload({ waitUntil: 'domcontentloaded' })
await enterWorkbench(page)
await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.querySelectorAll('[id^="nf-char-"]').length > 5, { timeout: 20000 })
await sleep(800)

const card1 = page.locator('#nf-char-1')
const card3 = page.locator('#nf-char-3')
const card5 = page.locator('#nf-char-5')
const expand = async (card) => {
  await card.locator('button[aria-label^="展开"]').click()
  await sleep(350)
}

/* ---------- 1 分组 ---------- */
await expand(card1)
const groups = card1.locator('[data-testid^="nf-group-"]')
ok('一张卡里 5 个字段小节', (await groups.count()) === 5, String(await groups.count()))
const head0 = (await groups.nth(0).innerText()).replace(/\s+/g, ' ')
ok('第一小节是三件套', /三件套/.test(head0), head0.slice(0, 24))
ok('三件套默认展开', (await groups.nth(0).locator('button').first().getAttribute('aria-expanded')) === 'true')
const closed = await page.evaluate(() => {
  const card = document.querySelector('#nf-char-1')
  const gs = [...(card?.querySelectorAll('[data-testid^="nf-group-"]') ?? [])]
  return gs.slice(1).filter((g) => g.querySelector('button')?.getAttribute('aria-expanded') === 'false').length
})
ok('其余四节默认收起', closed === 4, String(closed))
ok('三件套齐全的人：组头 3/3、不报缺', /3\/3/.test(head0) && !/缺/.test(head0), head0)
const h = await card1.boundingBox()
ok('展开态卡片高度不再 868（< 520）', Boolean(h) && h.height < 520, String(Math.round(h?.height ?? 0)))

await expand(card3)
const head3 = (await card3.locator('[data-testid^="nf-group-"]').nth(0).innerText()).replace(/\s+/g, ' ')
ok('三件套全空的人：0/3 + 缺 3 项必填', /0\/3/.test(head3) && /缺 3 项必填/.test(head3), head3)
const miss = card3.locator('[data-testid="nf-req-missing-want"]')
ok('必填没写的格子带黄框锚点', (await miss.count()) === 1)
const missBox = await miss.boundingBox()
ok('黄框那一格确实占着位置（不是零高）', Boolean(missBox) && missBox.height > 20, String(Math.round(missBox?.height ?? 0)))
ok('格子上写着「必填」', /必填/.test(await miss.innerText()))

/* 2 写完一项，黄框消失 */
await miss.locator('textarea').fill('想要一个名分')
await sleep(900)
ok('写完 want：黄框当场消失', (await card3.locator('[data-testid="nf-req-missing-want"]').count()) === 0)
const head3b = (await card3.locator('[data-testid^="nf-group-"]').nth(0).innerText()).replace(/\s+/g, ' ')
ok('组头跟着变成 1/3、缺 2 项', /1\/3/.test(head3b) && /缺 2 项必填/.test(head3b), head3b)

/* 3 收起别的节里也能展开 */
await card1.locator('[data-testid="nf-group-身份与挂靠"] button').first().click()
await sleep(300)
ok('点「身份与挂靠」展开出姓名框', (await card1.locator('[data-testid="nf-group-身份与挂靠"] input').count()) > 0)

/* ---------- 4 出场章徽章 ---------- */
const chBtn = card1.locator('[data-testid="nf-char-chapters-1"]')
ok('人物01 卡头有「出场 2 章」', /出场 2 章/.test(await chBtn.innerText()), await chBtn.innerText())
await chBtn.click()
await sleep(300)
const pop = page.locator('[data-testid="nf-chapter-pop"]')
ok('点开弹出章清单', (await pop.count()) === 1)
const popText = (await pop.innerText()).replace(/\s+/g, ' ')
ok('清单里有第 1 章、第 2 章', /第 1 章/.test(popText) && /第 2 章/.test(popText), popText.slice(0, 40))
ok('清单里没有第 3 章（他没挂那章）', !/第 3 章/.test(popText))
const popBox = await pop.boundingBox()
ok('弹层在卡头下方、没被裁掉', Boolean(popBox) && popBox.height > 30, String(Math.round(popBox?.height ?? 0)))
ok(
  '人物05 没挂章：写「未挂章」',
  /未挂章/.test(await card5.innerText()),
  (await card5.innerText()).replace(/\s+/g, ' ').slice(0, 30),
)
await pop.locator('a').nth(1).click()
await sleep(600)
ok('点第 2 章跳到 /chapters?id=2', /#\/chapters\?id=2/.test(page.url()), page.url())

await page.goto(`${BASE}/#/characters`, { waitUntil: 'domcontentloaded' })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => document.querySelectorAll('[id^="nf-char-"]').length > 5, { timeout: 20000 })
await sleep(700)

/* ---------- 5 排序 ---------- */
const sortSel = page.locator('select[aria-label="档案排序"]')
ok('档案区有排序下拉', (await sortSel.count()) === 1)
ok('四个排序项都在', (await sortSel.locator('option').count()) === 4)
const firstName = async () =>
  (await page.locator('[id^="nf-char-"]').first().locator('span.font-semibold').first().innerText()).trim()
ok('默认手动：第一张是人物01', (await firstName()) === '人物01', await firstName())
ok('手动排序下每张卡有 ↑↓', (await page.locator('#nf-char-1 button[aria-label="上移"]').count()) === 1)
await page.locator('#nf-char-1 button[aria-label="下移"]').click()
await sleep(800)
ok('点下移：人物02 换到第一', (await firstName()) === '人物02', await firstName())
await page.locator('#nf-char-1 button[aria-label="上移"]').click()
await sleep(800)
ok('再点回来：人物01 复位', (await firstName()) === '人物01', await firstName())

await sortSel.selectOption('role')
await sleep(600)
const roleFirst = await firstName()
ok('按功能位：主角排第一（人物02）', roleFirst === '人物02', roleFirst)
ok('按功能位时没有 ↑↓（顺序不是手动排的）', (await page.locator('#nf-char-2 button[aria-label="上移"]').count()) === 0)
await sortSel.selectOption('name')
await sleep(600)
ok('按姓名仍从人物01 起（编号同长、字典序）', (await firstName()) === '人物01', await firstName())
await sortSel.selectOption('first')
await sleep(600)
ok('按首现章：正文第 1 章露面的人在前', ['人物01', '人物02', '人物03'].includes(await firstName()), await firstName())
await sortSel.selectOption('manual')
await sleep(500)

/* ---------- 6 批量选择 ---------- */
await page.getByRole('button', { name: '批量选择' }).click()
await sleep(400)
ok('开批量：卡片头出复选框', (await page.locator('#nf-char-1 input[type="checkbox"]').count()) === 1)
await page.getByRole('button', { name: /全选当前/ }).click()
await sleep(400)
ok('全选当前 30 张 → 已选 30', /已选 30/.test(await page.locator('body').innerText()))
await page.getByRole('button', { name: '清空选择' }).click()
await sleep(400)
ok('清空后批量条消失', (await page.getByRole('button', { name: '清空选择' }).count()) === 0)

/* ---------- 7 窄窗口 ---------- */
await expand(page.locator('#nf-char-3'))
await page.setViewportSize({ width: 960, height: 620 })
await sleep(900)
const ov = await page.evaluate(() => ({
  main: (document.querySelector('main') ?? document.documentElement).scrollWidth - (document.querySelector('main') ?? document.documentElement).clientWidth,
  doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
}))
ok('960 横向不溢出', ov.main <= 0 && ov.doc <= 0, JSON.stringify(ov))
ok('960 下排序下拉仍在', (await page.locator('select[aria-label="档案排序"]').count()) === 1)
ok('页面没有 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await browser.close()
server.kill()
console.log(fail.length ? `\nFAILED ${fail.length}: ${fail.join(' / ')}` : '\nALL PASS')
process.exit(fail.length ? 1 : 0)

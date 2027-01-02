/**
 * 题材适配的界面证据（2027-01-02）。跑法：先 npx vite build，再 node e2e/verify-genre-fit.mjs
 *
 * 用户的要求是「无关的界面就别显示，折叠会误导；而且玄幻能写女频、言情能写男频。」
 * 模块层的不变量已由 scripts/audit-genre-fit.mjs 守住（34 × 11 = 374 组合），
 * 这里补的是**界面上真的照做了**：
 *
 *   1) 现代都市：设定页没有「力量体系 / 金手指」两栏，势力那栏叫「组织与公司」；
 *   2) 古言（历史池）：力量体系同样不许出现，势力叫「门第与人情」；
 *   3) 玄幻 × 女频（跨界组合）：力量体系在，且叫「境界」——频道不许把题材的栏拿走；
 *   4) 频道永远是 11 个：题材定成玄幻，频道的下拉里还是 11 条；
 *   5) 频道只改叫法、不夺模块：玄幻 × 同人衍生小说 → 时间线叫「原作年表」；
 *   6) 系列 / 宇宙是库级结构：单本现代都市看不到入口，两本就有；建了系列卡片上看得见归属。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_GF ?? 4361)
const BASE = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
process.on('exit', () => {
  if (!server.killed) server.kill()
})
let up = false
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(BASE)).ok) {
      up = true
      break
    }
  } catch {
    await sleep(250)
  }
}
if (!up) {
  console.error(`preview 没起来（端口 ${PORT}）`)
  process.exit(1)
}

let pass = 0
let fail = 0
const ok = (name, cond, got) => {
  if (cond) {
    pass++
    console.log(`PASS  ${name}`)
  } else {
    fail++
    console.log(`FAIL  ${name}: ${typeof got === 'string' ? got : JSON.stringify(got)}`)
  }
}

async function seed(page, { group, subs, channel, verdict = '', note = '', opening = '', extras = false, books = 1, universeName = '' }) {
  await page.evaluate(
    async ({ group, subs, channel, verdict, note, opening, extras, books, universeName }) => {
      localStorage.setItem('nf:sync-token', 'e2e')
      localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
      localStorage.removeItem('nf:active-role')
      const open = () =>
        new Promise((resolve) => {
          const r = indexedDB.open('novel-forge')
          r.onsuccess = () => resolve(r.result)
          r.onerror = () => resolve(null)
        })
      const db = await open()
      if (!db) return
      const now = Date.now()
      await new Promise((resolve) => {
        const tx = db.transaction(['projects', 'signals', 'benchmarks', 'readers', 'universes'], 'readwrite')
        tx.objectStore('projects').put({
          id: 1,
          gid: crypto.randomUUID(),
          title: '题材适配',
          genreGroup: group,
          subGenres: subs,
          tags: [],
          pitch: '一句话卖点，用来把选题页填成有内容的形状',
          channel,
          platform: '番茄',
          targetWords: 1000000,
          chapterWords: 3000,
          dailyWords: 6000,
          verdict,
          verdictNote: note,
          opening,
          alternatives: [],
          universeId: universeName ? 1 : null,
          createdAt: now,
          updatedAt: now,
        })
        // 库里有第二本书：系列才成立（universeHint 的口径也是「至少两本」）
        for (let b = 2; b <= books; b++) {
          tx.objectStore('projects').put({
            id: b,
            gid: crypto.randomUUID(),
            title: `同系列第 ${b} 本`,
            genreGroup: group,
            subGenres: subs,
            tags: [],
            pitch: '',
            channel,
            platform: '',
            targetWords: 0,
            chapterWords: 0,
            dailyWords: 0,
            universeId: universeName ? 1 : null,
            createdAt: now,
            updatedAt: now - b,
          })
        }
        if (universeName) {
          tx.objectStore('universes').put({ id: 1, name: universeName, note: '', createdAt: now, updatedAt: now })
        }
        if (extras) {
          // 信号 1 条、样本 SAMPLE_MIN（=10）本、读者画像填过：正好把「开书前核对」补齐
          tx.objectStore('signals').put({
            projectId: 1,
            sampleDate: '2027-01-02',
            sameGenreInTop50: 9,
            topAvgWords: 120,
            newInRank90d: 4,
            note: '',
            updatedAt: now,
          })
          for (let i = 0; i < 10; i++) {
            tx.objectStore('benchmarks').put({
              projectId: 1,
              title: `对标${i}`,
              author: '某作者',
              words: 90,
              status: '连载',
              favorites: 100000,
              firstOrder: 8000,
              dailyWords: 6000,
              chapterWords: 2000,
              rating: 4.5,
              tags: [],
              blurb: '',
              opening: '',
              firstOrderEstimate: false,
              updatedAt: now,
            })
          }
          tx.objectStore('readers').put({
            projectId: 1,
            malePct: 70,
            ageRange: '18-25',
            scene: '通勤',
            payHabit: '看心情',
            pitfalls: [],
            note: '',
            updatedAt: now,
          })
        }
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      })
    },
    { group, subs, channel, verdict, note, opening, extras, books, universeName },
  )
}

const { chromium } = await import('playwright')
const browser = await chromium.launch(chromiumLaunchOptions())

async function openAt(hash, project) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  await page.goto(BASE)
  await seed(page, project)
  await sleep(400)
  await page.reload()
  await enterWorkbench(page)
  await page.goto(`${BASE}/#${hash}`)
  await sleep(1400)
  return { page, ctx }
}

/** 设定页当前这一排栏目的 id 与显示名 */
async function tabsOf(page) {
  return page.$$eval('[data-setting-tab]', (els) =>
    els.map((e) => ({ id: e.getAttribute('data-setting-tab'), label: e.innerText.split('\n')[0].trim() })),
  )
}

/* ① 现代都市：现实题材不该看见境界与金手指 */
{
  const { page, ctx } = await openAt('/setting', { group: '现实与时代类', subs: ['现代都市'], channel: '男频' })
  const tabs = await tabsOf(page)
  const ids = tabs.map((t) => t.id)
  ok('现代都市：没有「力量体系」栏', !ids.includes('力量体系'), ids)
  ok('现代都市：没有「金手指」栏', !ids.includes('金手指'), ids)
  ok('现代都市：势力那栏叫「组织与公司」', tabs.some((t) => t.id === '势力' && t.label === '组织与公司'), tabs)
  await ctx.close()
}

/* ② 古言：历史池把力量体系收掉，但叫法换成它自己的 */
{
  const { page, ctx } = await openAt('/setting', { group: '历史、古风类', subs: ['古言/古代世俗'], channel: '女频' })
  const tabs = await tabsOf(page)
  const ids = tabs.map((t) => t.id)
  ok('古言：没有「力量体系」栏', !ids.includes('力量体系'), ids)
  ok('古言：势力那栏叫「门第与人情」', tabs.some((t) => t.id === '势力' && t.label === '门第与人情'), tabs)
  await ctx.close()
}

/* ③ 玄幻 × 女频：跨界组合必须成立，频道不许把「境界」拿走 */
{
  const { page, ctx } = await openAt('/setting', { group: '幻想类', subs: ['玄幻'], channel: '女频' })
  const tabs = await tabsOf(page)
  ok('玄幻 × 女频：力量体系在，且叫「境界」', tabs.some((t) => t.id === '力量体系' && t.label === '境界'), tabs)
  ok('玄幻 × 女频：金手指也在', tabs.some((t) => t.id === '金手指'), tabs.map((t) => t.id))
  await ctx.close()
}

/* ④ 频道恒 11：题材定成玄幻、频道选女频，下拉里仍然 11 条 */
{
  const { page, ctx } = await openAt('/setup', { group: '幻想类', subs: ['玄幻'], channel: '女频' })
  const select = page.locator('select').filter({ has: page.locator('option[value="男频"]') }).first()
  const n = await select.locator('option').count()
  ok('玄幻 × 女频：频道下拉 11 条全在（含「请选择」共 12 项）', n === 12, n)
  await ctx.close()
}

/* ⑤ 频道只改叫法、不夺模块：玄幻 × 同人衍生小说 → 时间线叫「原作年表」，境界也还在 */
{
  const { page, ctx } = await openAt('/timeline', { group: '幻想类', subs: ['玄幻'], channel: '同人衍生小说' })
  const main = await page.locator('#main').innerText()
  ok('玄幻 × 同人：时间线叫「原作年表」（频道带来的叫法）', main.includes('原作年表'), main.replace(/\s+/g, ' ').slice(0, 70))
  await ctx.close()
  const { page: p2, ctx: c2 } = await openAt('/setting', { group: '幻想类', subs: ['玄幻'], channel: '同人衍生小说' })
  const tabs = await tabsOf(p2)
  ok('玄幻 × 同人：频道没把「境界」拿走', tabs.some((t) => t.id === '力量体系' && t.label === '境界'), tabs)
  await c2.close()
}

/* ⑥ 项目库「档案」里的「宇宙 / 系列」：库级入口，与单本题材无关 */
{
  const { page, ctx } = await openAt('/projects', { group: '现实与时代类', subs: ['现代都市'], channel: '男频' })
  await page.getByRole('button', { name: '档案' }).first().click()
  await sleep(300)
  ok('单本现代都市：档案里没有「宇宙 / 系列」（点进去只会是空说明）', (await page.getByTestId('menu-universe').count()) === 0, '')
  await ctx.close()
}
{
  const { page, ctx } = await openAt('/projects', {
    group: '现实与时代类',
    subs: ['现代都市'],
    channel: '男频',
    books: 2,
  })
  await page.getByRole('button', { name: '档案' }).first().click()
  await sleep(300)
  ok('两本现代都市：档案里有「宇宙 / 系列」（系列与题材无关）', (await page.getByTestId('menu-universe').count()) >= 1, '')
  await ctx.close()
}
{
  const { page, ctx } = await openAt('/projects', {
    group: '现实与时代类',
    subs: ['现代都市'],
    channel: '男频',
    books: 2,
    universeName: '夜班宇宙',
  })
  await page.getByRole('button', { name: '档案' }).first().click()
  await sleep(300)
  ok('已建系列：档案里仍进得去', (await page.getByTestId('menu-universe').count()) >= 1, '')
  const badges = await page.getByTestId('card-universe').allInnerTexts()
  ok('已建系列：卡片上标明「系列 · 夜班宇宙」', badges.length >= 1 && badges[0].includes('夜班宇宙'), badges)
  await ctx.close()
}

/* ⑦ 方向页「开书前还差 N 项」：只列没过的，全过就不出现 */
{
  const { page, ctx } = await openAt('/direction', {
    group: '幻想类',
    subs: ['玄幻'],
    channel: '男频',
    verdict: 'doing',
    opening: '开局三章',
    extras: false, // 信号 / 样本 / 读者都没填
  })
  const strip = page.getByTestId('start-missing')
  ok('方向页：缺东西时列出「开书前还差」', (await strip.count()) === 1, '')
  const text = await strip.innerText()
  ok('还差的东西里包含「对标样本」', text.includes('对标样本'), text.replace(/\s+/g, ' ').slice(0, 80))
  ok('还差的东西里包含「差异化备选 3 条」（决定是「做」时才要）', text.includes('差异化备选'), text.replace(/\s+/g, ' ').slice(0, 80))
  ok('还差的东西里包含「读者画像」', text.includes('读者画像'), text.replace(/\s+/g, ' ').slice(0, 80))
  await ctx.close()
}
{
  const { page, ctx } = await openAt('/direction', {
    group: '幻想类',
    subs: ['玄幻'],
    channel: '男频',
    verdict: 'not',
    note: '同类已有三本头部',
    opening: '开局三章',
    extras: true,
  })
  const left = await page.getByTestId('start-missing').count()
  if (left) console.log(`      （还差：${(await page.getByTestId('start-missing').innerText()).replace(/\s+/g, ' ')}）`)
  ok('方向页：全齐了就整条不渲染（不是折叠）', left === 0, left)
  await ctx.close()
}

await browser.close()
server.kill()
console.log(`\n${pass}/${pass + fail} 通过`)
process.exit(fail ? 1 : 0)

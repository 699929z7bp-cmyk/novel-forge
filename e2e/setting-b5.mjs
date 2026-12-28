/**
 * 设定页 · P2 验收（B5）：深色、60 条、1024 / 1440、可及名。
 *
 * 这四条此前一条断言都没有：
 *   E10  深色下不许再出现浅色告警底，字与底的对比度要够
 *   E8   60 条名词：首屏能新增，两屏内能定位到某一条
 *   E11  1440 三栏 / 1024 两栏都不许横向溢出
 *   G2   删除按钮念得出来是谁（aria-label 带条目名）
 *
 * 跑法：先 npm run build，再 node e2e/setting-b5.mjs
 * 浏览器：优先 PW_CHROME（本机用 Edge），否则用 playwright 自带 chromium
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { enterWorkbench } from './enter.mjs'
import { chromiumLaunchOptions } from './chromium.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.env.NF_E2E_PORT ?? 4180)
const BASE = `http://127.0.0.1:${PORT}`

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build')
  process.exit(1)
}

const { chromium } = await import('playwright')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
})
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(BASE)).ok) break
  } catch {
    await sleep(250)
  }
}
const stop = () => {
  if (!server.killed) server.kill()
}
process.on('exit', stop)

const fail = []
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : `  （应为 ${JSON.stringify(expected)}）`}`)
  if (!ok) fail.push(name)
}
const note = (name, actual) => console.log(`INFO  ${name}: ${JSON.stringify(actual)}`)

const browser = await chromium.launch({ headless: true, ...chromiumLaunchOptions() })

const TERMS = 60

/** 打开一个会话：主题、视口、种子数据一次做完 */
async function open({ theme = 'light', width = 1440, height = 900, terms = 3 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  await ctx.route('**/*tcloudbasegateway.com/**', (r) => r.abort())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${BASE}/#/projects`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(
    async ({ theme, terms }) => {
      localStorage.setItem('nf:theme', theme)
      localStorage.setItem('nf:sync-token', 's-fake-token')
      localStorage.setItem('novel-forge-app', JSON.stringify({ state: { currentProjectId: 1 }, version: 0 }))
      await new Promise((res) => {
        const r = indexedDB.open('novel-forge')
        r.onsuccess = () => {
          const db = r.result
          const now = Date.now()
          const tx = db.transaction(['projects', 'characters', 'terms', 'factions'], 'readwrite')
          tx.objectStore('projects').put({
            id: 1,
            gid: crypto.randomUUID(),
            title: '六十条',
            genreGroup: '玄幻',
            subGenres: [],
            tags: [],
            pitch: '',
            channel: '男频免费',
            targetWords: 600000,
            chapterWords: 2000,
            dailyWords: 4000,
            stockWords: 0,
            startDate: '2026-01-01',
            createdAt: now,
            updatedAt: now,
          })
          tx.objectStore('characters').put({
            id: 1,
            gid: crypto.randomUUID(),
            projectId: 1,
            name: '沈砚',
            aliases: ['阿砚'],
            role: '主角',
            appearance: '',
            personality: '',
            want: '',
            obstacle: '',
            relationCurve: '—',
            catchphrase: '',
            keepsake: '',
            faction: '听雪楼',
            arc: '',
            firstChapter: 1,
            createdAt: now,
            updatedAt: now,
          })
          tx.objectStore('factions').put({
            id: 1,
            gid: crypto.randomUUID(),
            projectId: 1,
            name: '听雪楼',
            type: '门派',
            ideology: '',
            stance: '中立',
            allies: [],
            enemies: [],
            members: '',
            note: '',
            revealVolume: null,
            order: 1,
            createdAt: now,
            updatedAt: now,
          })
          // 60 条名词：名字都不同，最后一条故意用「青蚨钱」这类少见的词，方便搜
          for (let i = 1; i <= terms; i++) {
            tx.objectStore('terms').put({
              id: i,
              gid: crypto.randomUUID(),
              projectId: 1,
              name: `词条${String(i).padStart(2, '0')}`,
              type: i % 3 === 0 ? '地名' : i % 3 === 1 ? '道具' : '概念',
              definition: `第 ${i} 条的解释`,
              aliases: [],
              note: '',
              firstChapter: 1,
              createdAt: now,
              updatedAt: now,
            })
          }
          tx.objectStore('terms').put({
            id: 900,
            gid: crypto.randomUUID(),
            projectId: 1,
            name: '青蚨钱',
            type: '道具',
            definition: '会自己回来的铜钱',
            aliases: ['青蚨'],
            note: '',
            firstChapter: 1,
            createdAt: now,
            updatedAt: now,
          })
          tx.oncomplete = res
        }
      })
    },
    { theme, terms },
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
  await enterWorkbench(page)
  return { ctx, page, errors }
}

const tabs = (page) => page.getByRole('tablist', { name: '设定分区' }).getByRole('tab')
const rows = (page) => page.locator('[role="listbox"] [role="option"]')
const listbox = (page) => page.locator('[role="listbox"]')

/* ---------------- E11 1440：三栏不溢出 ---------------- */
{
  const { ctx, page, errors } = await open({ width: 1440, height: 900, terms: 3 })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  // 固定 sleep 在多脚本串跑时会抢不到首屏；显式等列表行出现更稳
  await rows(page).first().waitFor({ timeout: 15000 })

  check('1440：名词表有列表', (await rows(page).count()) > 0, true)
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }))
  check('1440：整页没有横向溢出', overflow.doc <= 1 && overflow.body <= 1, true)

  const cols = await page.evaluate(() => {
    const list = document.querySelector('[role="listbox"]')
    const listCard = list?.closest('div[class*="rounded"]') || list?.parentElement
    const field = document.querySelector('[data-setting-field]')
    const detailCard = field?.closest('div[class*="rounded"]') || null
    const r1 = listCard?.getBoundingClientRect()
    const r2 = (detailCard ?? field)?.getBoundingClientRect()
    return {
      list: r1 ? { l: Math.round(r1.left), r: Math.round(r1.right), w: Math.round(r1.width) } : null,
      detail: r2 ? { l: Math.round(r2.left), r: Math.round(r2.right) } : null,
    }
  })
  check('1440：列表与详情左右分栏（详情在列表右侧）', !!cols.list && !!cols.detail && cols.detail.l >= cols.list.r - 2, true)
  check('1440：列表列宽 300~340（三栏里最窄那栏）', cols.list?.w >= 290 && cols.list?.w <= 345, true)
  check('1440：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- E11 1024：两栏，仍然不溢出 ---------------- */
{
  const { ctx, page, errors } = await open({ width: 1024, height: 768, terms: 3 })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  // 固定 sleep 在多脚本串跑时会抢不到首屏；显式等列表行出现更稳
  await rows(page).first().waitFor({ timeout: 15000 })
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }))
  check('1024：没有横向溢出（页面不许出横向滚动条）', overflow.doc <= 1 && overflow.body <= 1, true)
  check('1024：列表还在（不许整栏被挤没）', (await rows(page).count()) > 0, true)
  const box = await page.evaluate(() => {
    const list = document.querySelector('[role="listbox"]')
    const card = list?.closest('div[class*="rounded"]') || list?.parentElement
    const r = card?.getBoundingClientRect()
    // 详情栏是列表卡片的下一个兄弟
    const detail = card?.nextElementSibling?.getBoundingClientRect()
    return {
      w: r ? Math.round(r.width) : null,
      stacked: r && detail ? detail.top >= r.bottom - 2 : null,
      detailW: detail ? Math.round(detail.width) : null,
    }
  })
  // 0.4.0 全站去掉断点后，设定工作台改成「任何窗口都并排」：960 里列表 280–320、
  // 详情约 390，单列表单够用（见 SettingWorkbench 里那段注释）。v0.1.57 的「1024 上下堆叠」
  // 已经不成立，这里钉住的是并排两栏的宽度区间。
  check('1024：列表与详情并排', box.stacked === false, true)
  check('1024：列表列宽 280–340', box.w != null && box.w >= 280 && box.w <= 340, true)
  check('1024：详情列宽 ≥340（单列表单够用）', box.detailW != null && box.detailW >= 340, true)
  note('1024 列表列宽', box.w)
  note('1024 详情列宽', box.detailW)
  check('1024：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- E8 60 条：首屏能新增、两屏内定位 ---------------- */
{
  const { ctx, page, errors } = await open({ width: 1440, height: 900, terms: TERMS })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await sleep(1100)

  check(`名词表共 ${TERMS + 1} 条`, await rows(page).count(), TERMS + 1)

  const add = page.getByRole('button', { name: /加一个名词/ }).first()
  const addBox = await add.boundingBox()
  // 页面顶部是体检 + 自检两块诊断，工作台在它们下面；所以说的是「一屏之内能滚到新增」，
  // 而不是「不用滚」——把诊断挪走是 B2 的结构决定，不在这一批翻。
  check('60 条：滚一屏之内能看到新增按钮', !!addBox && addBox.y - 900 + addBox.height <= 900, true)
  note('新增按钮初始位置', addBox && { y: Math.round(addBox.y), h: Math.round(addBox.height) })

  // 滚到工作台之后，列表内部再怎么滚，新增按钮都不该跑掉（sticky）
  await add.scrollIntoViewIfNeeded()
  await sleep(300)
  const before = await page.evaluate(() => {
    const box = document.querySelector('[role="listbox"]')
    return { top: box?.scrollTop ?? 0, h: box?.clientHeight ?? 0, sh: box?.scrollHeight ?? 0 }
  })
  await page.evaluate(() => {
    const box = document.querySelector('[role="listbox"]')
    if (box) box.scrollTop = box.scrollHeight
  })
  await sleep(300)
  const addAfter = await add.boundingBox()
  check('60 条：列表滚到底后，新增按钮仍在视口内（sticky）', !!addAfter && addAfter.y >= 0 && addAfter.y + addAfter.height <= 900, true)
  await page.evaluate(() => {
    const box = document.querySelector('[role="listbox"]')
    if (box) box.scrollTop = 0
  })
  await sleep(200)

  const search = page.getByTestId('nf-set-search').first()
  await search.fill('青蚨')
  await sleep(300)
  check('搜「青蚨」只命中一条', await rows(page).count(), 1)
  check('命中的是青蚨钱', (await rows(page).first().innerText()).includes('青蚨钱'), true)

  const inView = await page.evaluate(() => {
    const row = document.querySelector('[role="listbox"] [role="option"]')
    const box = document.querySelector('[role="listbox"]')
    if (!row || !box) return null
    const r = row.getBoundingClientRect()
    const b = box.getBoundingClientRect()
    return { rowTop: Math.round(r.top), boxTop: Math.round(b.top), boxBottom: Math.round(b.bottom), scrollTop: Math.round(box.scrollTop) }
  })
  check(
    '命中行在列表可视区内（搜索结果不用手动翻）',
    !!inView && inView.rowTop >= inView.boxTop - 1 && inView.rowTop <= inView.boxBottom - 1,
    true,
  )
  note('60 条列表滚动参数（内滚，不再把整页拉长）', before)
  check('60 条：列表自己滚，不把整页拉长（内容高度 > 可视高度）', before.sh > before.h * 2, true)

  await search.fill('')
  await sleep(300)
  check('60 条：清掉搜索后仍是 61 条（筛选不残留）', await rows(page).count(), TERMS + 1)

  check('60 条：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- E10 深色：不许浅底、对比度要够 ---------------- */
{
  const { ctx, page, errors } = await open({ theme: 'dark', width: 1440, height: 900, terms: 3 })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  await sleep(1000)

  check('深色：html 上有 dark 类', await page.evaluate(() => document.documentElement.classList.contains('dark')), true)

  // 浅色告警底（warn / danger 的浅色值）在深色下出现任何一个都算没迁干净
  const lightBgs = await page.evaluate(() => {
    const light = new Set([
      'rgb(253, 245, 228)',
      'rgb(248, 233, 201)',
      'rgb(252, 241, 239)',
      'rgb(248, 224, 220)',
      'rgb(254, 242, 242)',
      'rgb(254, 226, 226)',
    ])
    const hits = []
    document.querySelectorAll('*').forEach((el) => {
      const cs = getComputedStyle(el)
      if (light.has(cs.backgroundColor)) hits.push(`${el.tagName}.${String(el.className).slice(0, 40)}`)
      const c = cs.color
      if (['rgb(122, 90, 23)', 'rgb(140, 59, 50)', 'rgb(185, 28, 28)', 'rgb(153, 27, 27)'].includes(c)) {
        hits.push(`TEXT ${el.tagName}.${String(el.className).slice(0, 40)}`)
      }
    })
    return hits.slice(0, 8)
  })
  check('深色：没有残留的浅色告警底 / 深字', lightBgs, [])

  // 告警块的对比度：挑页面上真实出现的 warn / danger 块（找不到就跳过并记 INFO）
  const contrast = await page.evaluate(() => {
    const lum = (rgb) => {
      const [r, g, b] = rgb.map((v) => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const parse = (s) => (s.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number)
    const ratio = (a, b) => {
      const [l1, l2] = [lum(parse(a)), lum(parse(b))].sort((x, y) => y - x)
      return (l1 + 0.05) / (l2 + 0.05)
    }
    const bgOf = (el) => {
      let cur = el
      while (cur) {
        const c = getComputedStyle(cur).backgroundColor
        if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c
        cur = cur.parentElement
      }
      return getComputedStyle(document.body).backgroundColor
    }
    // 找带 warn / danger 字色的元素（这两族在深色下必须是浅字压暗底）
    const out = []
    document.querySelectorAll('*').forEach((el) => {
      const c = getComputedStyle(el).color
      const n = parse(c)
      if (n.length < 3) return
      const warm = n[0] > 200 && n[1] > 140 && n[2] < 200 && Math.abs(n[0] - n[1]) < 90
      if (!warm) return
      const text = (el.textContent || '').trim()
      if (!text || text.length > 40) return
      out.push({ text: text.slice(0, 16), ratio: Math.round(ratio(c, bgOf(el)) * 100) / 100 })
    })
    return out.slice(0, 6)
  })
  note('深色告警字对比度样本', contrast)
  const lowContrast = contrast.filter((c) => c.ratio < 4.5)
  check('深色：告警字与底的对比度都 ≥ 4.5:1', lowContrast, [])
  check('深色：无页面异常', errors, [])
  await ctx.close()
}

/* ---------------- G2 可及名：删除按钮念得出是谁 ---------------- */
{
  const { ctx, page, errors } = await open({ width: 1440, height: 900, terms: 3 })
  await page.goto(`${BASE}/#/setting?tab=${encodeURIComponent('名词表')}`, { waitUntil: 'domcontentloaded' })
  // 固定 sleep 在多脚本串跑时会抢不到首屏；显式等列表行出现更稳
  await rows(page).first().waitFor({ timeout: 15000 })
  await rows(page).first().click()
  await sleep(300)

  const names = await page.evaluate(() =>
    Array.from(document.querySelectorAll('button'))
      .map((b) => b.getAttribute('aria-label') || '')
      .filter((s) => s.startsWith('删除')),
  )
  check('删除按钮的可及名以「删除「」开头', names.length > 0 && names.every((s) => /^删除「.+」$/.test(s)), true)
  note('可及名样本', names.slice(0, 3))

  await page.getByRole('button', { name: /^删除/ }).first().click()
  await sleep(250)
  const armed = await page.evaluate(() =>
    Array.from(document.querySelectorAll('button'))
      .map((b) => b.getAttribute('aria-label') || '')
      .filter((s) => s.startsWith('确认删除')),
  )
  check('确认态的可及名带上同一个名字', armed.length === 1 && /^确认删除「.+」$/.test(armed[0]), true)
  note('确认态可及名', armed)
  check('可及名：无页面异常', errors, [])
  await ctx.close()
}

await browser.close()
if (fail.length) {
  console.log(`\n${fail.length} 条未通过：${fail.join(' / ')}`)
  process.exit(1)
}
console.log('\n全部通过')
process.exit(0)
